var Plotly = require('../../../lib/index');
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

// AnnZarro: typed arrays through scattergl and scatter3d (ANNZARRO_CHANGES.md)

function f32(n, seed) {
    var a = new Float32Array(n);
    var s = seed;
    for(var i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

describe('scattergl typed positions', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function trace(x, y, extra) {
        var t = {type: 'scattergl', mode: 'markers', x: x, y: y};
        for(var k in extra) t[k] = extra[k];
        return t;
    }
    function stash(i) { return gd.calcdata[i][0].t; }
    function groups() { return gd._fullLayout._plots.xy._scene.scatter2d.groups; }

    function options(i) { return gd._fullLayout._plots.xy._scene.markerOptions[i]; }
    // bytes of Float32 data sent to the GPU (bufferData and bufferSubData)
    function countUploads() {
        var uploads = [];
        ['bufferData', 'bufferSubData'].forEach(function(name) {
            var orig = WebGLRenderingContext.prototype[name];
            spyOn(WebGLRenderingContext.prototype, name).and.callFake(function() {
                var d = arguments[name === 'bufferData' ? 1 : 2];
                if(d instanceof Float32Array && d.byteLength) uploads.push(d.byteLength);
                return orig.apply(this, arguments);
            });
        });
        return uploads;
    }
    function pixels() {
        var canvas = gd.querySelector('.gl-canvas-context');
        var gl = canvas.getContext('webgl');
        var px = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }

    it('gives Float32 x and y of a markers-only trace to regl-scatter2d as they are: no calc positions, lazy ids', function(done) {
        var x = f32(1000, 1);
        var y = f32(1000, 2);
        Plotly.newPlot(gd, [trace(x, y)])
        .then(function() {
            var t = stash(0);
            expect(t.positions).toBeUndefined();
            expect(options(0).positions.x).toBe(x);
            expect(options(0).positions.y).toBe(y);
            expect(options(0).positions.count).toBe(1000);
            expect(t.ids instanceof Uint32Array).toBe(true);
            expect(t.ids[999]).toBe(999);
            // the group reads x and y from GPU segments, with no fract32 half and no interleaved buffer
            expect(groups()[0].xy.x).toBe(x);
            expect(groups()[0].xAttr.stride).toBe(4);
            expect(groups()[0].count).toBe(1000);
        })
        .then(done, done.fail);
    });

    it('keeps plain positions for plain arrays, lines, and log axes', function(done) {
        var x = f32(100, 3);
        var y = f32(100, 4);
        Plotly.newPlot(gd, [
            trace(Array.from(x), Array.from(y)),
            trace(x, y, {mode: 'lines+markers'}),
            trace(x, y, {xaxis: 'x2'})
        ], {xaxis2: {type: 'log', overlaying: 'x'}})
        .then(function() {
            expect(Array.isArray(stash(0).positions)).toBe(true);
            expect(Array.isArray(stash(1).positions)).toBe(true);
            expect(Array.isArray(stash(2).positions)).toBe(true);
        })
        .then(done, done.fail);
    });

    it('uploads chunks of one buffer once per axis, and nothing on a reorder, a restyle or new views of the same data', function(done) {
        var X = f32(1500, 5);
        var Y = f32(1500, 6);
        function chunks() {
            return [0, 500, 1000].map(function(a) { return trace(X.subarray(a, a + 500), Y.subarray(a, a + 500)); });
        }
        var uploads = countUploads();
        Plotly.newPlot(gd, chunks())
        .then(function() {
            // 1,500 points x 4 bytes, for x and for y
            expect(uploads).toEqual([6000, 6000]);
            uploads.length = 0;
            return Plotly.moveTraces(gd, [0], [2]);
        })
        .then(function() {
            return Plotly.restyle(gd, {'marker.color': 'red'}, [1]);
        })
        .then(function() {
            return Plotly.restyle(gd, {visible: 'legendonly'}, [0]);
        })
        .then(function() {
            return Plotly.restyle(gd, {visible: true}, [0]);
        })
        .then(function() {
            // new view objects of the same bytes (as an app that builds its traces anew)
            return Plotly.react(gd, chunks(), gd.layout);
        })
        .then(function() {
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            expect(uploads).toEqual([]);
            // new data: only its own bytes go up
            return Plotly.restyle(gd, {x: [f32(500, 9)]}, [1]);
        })
        .then(function() {
            expect(uploads).toEqual([2000]);
        })
        .then(done, done.fail);
    });

    it('a new datarevision uploads the same arrays again', function(done) {
        var x = f32(100, 10);
        var y = f32(100, 11);
        var uploads = countUploads();
        Plotly.newPlot(gd, [trace(x, y)], {datarevision: 1})
        .then(function() {
            uploads.length = 0;
            x[0] = 0.5;
            // without a new datarevision the same bytes are the same data
            return Plotly.react(gd, [trace(x.subarray(0), y)], {datarevision: 1});
        })
        .then(function() {
            expect(uploads).toEqual([]);
            return Plotly.react(gd, [trace(x, y)], {datarevision: 2});
        })
        .then(function() {
            expect(uploads).toEqual([400, 400]);
            expect(groups()[0].xy.rev).toBe(2);
        })
        .then(done, done.fail);
    });

    it('draws a trace across segments in pieces with the same pixels, selection included', function(done) {
        var createScatter = require('regl-scatter2d');
        var segment = createScatter.xySegment;
        var x = f32(3000, 12);
        var y = f32(3000, 13);
        var sel = [];
        for(var i = 0; i < 3000; i += 7) sel.push(i);
        var layout = {width: 400, height: 300, xaxis: {range: [0, 1]}, yaxis: {range: [0, 1]}};
        var whole, wholeSel;
        Plotly.newPlot(gd, [trace(x, y)], layout)
        .then(function() {
            expect(groups()[0].pieces).toBe(null);
            whole = pixels();
            return Plotly.restyle(gd, {selectedpoints: [sel]});
        })
        .then(function() {
            wholeSel = pixels();
            Plotly.purge(gd);
            // 1,024 points per segment
            createScatter.xySegment = 4096;
            return Plotly.newPlot(gd, [trace(x, y)], layout);
        })
        .then(function() {
            expect(groups()[0].pieces.length).toBe(3);
            expect(pixels()).toEqual(whole);
            return Plotly.restyle(gd, {selectedpoints: [sel]});
        })
        .then(function() {
            expect(pixels()).toEqual(wholeSel);
        })
        .then(function() { createScatter.xySegment = segment; }, function(e) { createScatter.xySegment = segment; throw e; })
        .then(done, done.fail);
    });

    it('autoranges as plain arrays do, and scans an array for its extremes once', function(done) {
        var x = f32(2000, 14);
        var y = f32(2000, 15);
        x[3] = NaN;
        var range;
        Plotly.newPlot(gd, [trace(Array.from(x), Array.from(y))])
        .then(function() {
            range = [gd._fullLayout.xaxis.range.slice(), gd._fullLayout.yaxis.range.slice()];
            return Plotly.react(gd, [trace(x, y)]);
        })
        .then(function() {
            expect([gd._fullLayout.xaxis.range, gd._fullLayout.yaxis.range]).toEqual(range);
            // a value changed in place is not seen until the datarevision says so
            x[0] = 5;
            return Plotly.restyle(gd, {'marker.color': 'red'});
        })
        .then(function() {
            expect(gd._fullLayout.xaxis.range).toEqual(range[0]);
            return Plotly.react(gd, [trace(x, y)], {datarevision: 1});
        })
        .then(function() {
            expect(gd._fullLayout.xaxis.range[1]).toBeGreaterThan(5);
        })
        .then(done, done.fail);
    });

    it('builds the hover tree of a big trace in calc only when there is hover, else on first read', function(done) {
        var n = 150000;
        var x = f32(n, 16);
        var y = f32(n, 17);
        function lazy(i) { return typeof Object.getOwnPropertyDescriptor(stash(i), 'tree').get === 'function'; }
        function hoverAt() {
            Plotly.Fx.hover(gd, {xval: x[777], yval: y[777]});
            return gd._hoverdata && gd._hoverdata[0].pointNumber;
        }
        var found;
        Plotly.newPlot(gd, [trace(x, y), trace(Array.from(x.subarray(0, 100000)), Array.from(y.subarray(0, 100000)))], {hovermode: 'closest'})
        .then(function() {
            // upstream: with hover, the tree is built in calc
            expect(lazy(0)).toBe(false);
            expect(lazy(1)).toBe(false);
            expect(typeof stash(0).tree.range).toBe('function');
            found = hoverAt();
            expect(found).toBe(777);
            return Plotly.react(gd, [trace(x, y, {hoverinfo: 'skip'}), trace(x, y)], {hovermode: 'closest'});
        })
        .then(function() {
            expect(lazy(0)).toBe(true);
            expect(lazy(1)).toBe(false);
            Plotly.purge(gd);
            return Plotly.newPlot(gd, [trace(x, y), trace(Array.from(x.subarray(0, 100000)), Array.from(y.subarray(0, 100000)))], {hovermode: false});
        })
        .then(function() {
            expect(lazy(0)).toBe(true);
            expect(lazy(1)).toBe(true);
            // hover turned on in place (not a calc edit): the first hover builds the tree and finds the same point
            return Plotly.relayout(gd, {hovermode: 'closest'});
        })
        .then(function() {
            expect(lazy(0)).toBe(true);
            expect(hoverAt()).toBe(found);
            expect(typeof stash(0).tree.range).toBe('function');
        })
        .then(done, done.fail);
    });

    it('keeps the fract32 half for doubles a float32 cannot hold', function(done) {
        Plotly.newPlot(gd, [trace([1000.0000001, 1000.0000002], [1, 2])])
        .then(function() {
            expect(groups()[0].fractZero).toBe(false);
            return Plotly.restyle(gd, {x: [[1, 2]]});
        })
        .then(function() {
            expect(groups()[0].fractZero).toBe(true);
        })
        .then(done, done.fail);
    });
});

describe('regl-scatter2d positions as regl buffers (splom)', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    it('still draws a splom, whose positions are {x, y} with a regl buffer, offset and count', function(done) {
        Plotly.newPlot(gd, [{
            type: 'splom',
            dimensions: [{values: Array.from(f32(300, 31))}, {values: Array.from(f32(300, 32))}, {values: Array.from(f32(300, 33))}],
            marker: {color: 'rgb(255, 0, 0)', size: 6}
        }], {width: 400, height: 400})
        .then(function() {
            var canvas = gd.querySelector('.gl-canvas-context');
            var gl = canvas.getContext('webgl');
            var px = new Uint8Array(canvas.width * canvas.height * 4);
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
            var red = 0;
            for(var i = 0; i < px.length; i += 4) if(px[i] > 200 && px[i + 1] < 60 && px[i + 3] > 200) red++;
            expect(red).toBeGreaterThan(1000);
        })
        .then(done, done.fail);
    });
});

describe('scatter3d flat typed positions', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function cloud(n, extra) {
        var t = {type: 'scatter3d', mode: 'markers', x: f32(n, 1), y: f32(n, 2), z: f32(n, 3),
            marker: {size: 4, color: 'blue', line: {width: 0}}};
        for(var k in extra) t[k] = extra[k];
        return t;
    }
    function obj(i) { return gd._fullLayout.scene._scene.traces[gd._fullData[i].uid].scatterPlot; }

    it('draws typed x, y and z from one Float32Array with constant colour and size', function(done) {
        Plotly.newPlot(gd, [cloud(1000)])
        .then(function() {
            var o = obj(0);
            expect(o.discActive).toBe(true);
            expect(o.points instanceof Float32Array).toBe(true);
            expect(o.points.length).toBe(3000);
            expect(o.discConst).toBeTruthy();
            expect(o.discConst.noPick).toBe(false);
            expect(o.vertexCount).toBe(1000);
        })
        .then(done, done.fail);
    });

    it('drops NaN points and keeps the original index for picking', function(done) {
        var t = cloud(10);
        t.x[3] = NaN;
        Plotly.newPlot(gd, [t])
        .then(function() {
            var o = obj(0);
            expect(o.pointCount).toBe(10);
            expect(o.vertexCount).toBe(9);
            var sel = {id: o.pickId, value: [0, 0, 7]};
            var r = o.pick(sel);
            expect(r.index).toBe(7);
            expect(r.position[1]).toBe(o.points[22]);
        })
        .then(done, done.fail);
    });

    it('keeps neither pick ids nor positions for hoverinfo skip', function(done) {
        Plotly.newPlot(gd, [cloud(1000, {hoverinfo: 'skip'})])
        .then(function() {
            var o = obj(0);
            expect(o.discConst.noPick).toBe(true);
            expect(o.points).toBe(null);
            expect(o.pick({id: o.pickId, value: [0, 0, 1]})).toBe(null);
        })
        .then(done, done.fail);
    });

    it('falls back to per-point arrays for per-point colours and other symbols', function(done) {
        var c = [];
        for(var i = 0; i < 100; i++) c.push(i % 2 ? 'red' : 'blue');
        Plotly.newPlot(gd, [
            cloud(100, {marker: {color: c, size: 4, line: {width: 0}}}),
            cloud(100, {marker: {symbol: 'square', size: 4, color: 'red', line: {width: 0}}})
        ])
        .then(function() {
            expect(obj(0).discActive).toBe(true);
            expect(obj(0).discConst).toBe(null);
            expect(Array.isArray(obj(0).points)).toBe(true);
            expect(obj(1).discActive).toBe(false);
            expect(Array.isArray(obj(1).points)).toBe(true);
        })
        .then(done, done.fail);
    });

    it('takes the per-point path for plain arrays', function(done) {
        var t = cloud(100);
        t.x = Array.from(t.x);
        Plotly.newPlot(gd, [t])
        .then(function() {
            expect(Array.isArray(obj(0).points)).toBe(true);
            expect(obj(0).discConst).toBe(null);
        })
        .then(done, done.fail);
    });
});

describe('scatter3d typed bounds, one scan', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function cloud(n, seed) {
        return {type: 'scatter3d', mode: 'markers', x: f32(n, seed), y: f32(n, seed + 1), z: f32(n, seed + 2),
            marker: {size: 4, color: 'blue', line: {width: 0}}};
    }
    function scene() { return gd._fullLayout.scene._scene; }
    function obj(i) { return scene().traces[gd._fullData[i].uid].scatterPlot; }
    // the bounds the per-point path gives: the finite points, scaled as doubles
    function expected(t, len) {
        var s = scene().dataScale;
        var lo = [Infinity, Infinity, Infinity];
        var hi = [-Infinity, -Infinity, -Infinity];
        for(var i = 0; i < len; i++) {
            var p = [t.x[i] * s[0], t.y[i] * s[1], t.z[i] * s[2]];
            if(isFinite(p[0]) && isFinite(p[1]) && isFinite(p[2])) {
                for(var d = 0; d < 3; d++) {
                    if(p[d] < lo[d]) lo[d] = p[d];
                    if(p[d] > hi[d]) hi[d] = p[d];
                }
            }
        }
        return [lo, hi];
    }

    it('gives the bounds of the per-point path for finite data, NaN data and arrays of unequal length', function(done) {
        var a = cloud(500, 1);
        var b = cloud(500, 11);
        b.y[7] = NaN;
        b.x[499] = 50;
        b.z[499] = NaN;
        var c = cloud(300, 21);
        c.x = f32(400, 31);
        Plotly.newPlot(gd, [a, b, c])
        .then(function() {
            expect(gd._fullData[0]._typedBounds).toBeTruthy();
            expect(gd._fullData[1]._typedBounds).toBe(null, 'a trace with a NaN keeps its own scan');
            expect(gd._fullData[2]._typedBounds).toBeUndefined('unequal lengths keep the scan per axis');
            expect(obj(0).bounds).toEqual(expected(a, 500));
            expect(obj(1).bounds).toEqual(expected(b, 500));
            expect(obj(2).bounds).toEqual(expected(c, 300));
            // the scene's scale counts every finite coordinate, as before: x = 50 of the point whose z is NaN
            expect(scene().dataScale[0]).toBeCloseTo(1 / 50, 3);
            expect(obj(0).vertexCount).toBe(500);
            expect(obj(1).vertexCount).toBe(498);
        })
        .then(done, done.fail);
    });

    it('keeps the scan while the same buffer ranges and datarevision come again', function(done) {
        var a = cloud(500, 1);
        var first;
        function scan() { return scene()._typedBounds[gd._fullData[0].uid]; }
        Plotly.newPlot(gd, [a], {datarevision: 1})
        .then(function() {
            first = scan();
            return Plotly.restyle(gd, 'marker.color', 'red');
        })
        .then(function() {
            expect(scan()).toBe(first);
            // new view objects of the same range are the same data
            return Plotly.restyle(gd, {x: [a.x.subarray(0)], y: [a.y.subarray(0)], z: [a.z.subarray(0)]});
        })
        .then(function() {
            expect(scan()).toBe(first);
            a.x[3] = 9;
            return Plotly.relayout(gd, 'datarevision', 2);
        })
        .then(function() {
            expect(scan()).not.toBe(first);
            expect(scan().hi[0]).toBe(9);
            first = scan();
            return Plotly.restyle(gd, {x: [f32(500, 77)]});
        })
        .then(function() {
            expect(scan()).not.toBe(first);
            expect(scan().hi[0]).toBeLessThan(1);
        })
        .then(done, done.fail);
    });
});

describe('scatter3d disc outline', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function point(marker) {
        return {type: 'scatter3d', mode: 'markers', x: [0], y: [0], z: [0], marker: marker};
    }
    function obj() { return gd._fullLayout.scene._scene.traces[gd._fullData[0].uid].scatterPlot; }

    it('draws marker.line.width as requested, not clamped to the GL line width range', function(done) {
        Plotly.newPlot(gd, [point({size: 40, color: 'red', line: {color: 'cyan', width: 6}})])
        .then(function() {
            var o = obj();
            expect(o.discActive).toBe(true);
            expect(o._discLineHalf(2)).toBe(6);
            expect(o._discLineHalf(1)).toBe(3);
            return Plotly.restyle(gd, {'marker.line.width': 0});
        })
        .then(function() {
            expect(obj()._discLineHalf(2)).toBe(0);
        })
        .then(done, done.fail);
    });

    it('a transparent fill with an opaque outline is an opaque ring', function(done) {
        Plotly.newPlot(gd, [point({size: 40, color: 'rgba(0,0,0,0)', line: {color: 'cyan', width: 2}})])
        .then(function() {
            var o = obj();
            expect(o.discActive).toBe(true);
            expect(o.hasAlpha).toBe(false);
            // without an outline the transparent fill still counts as transparent
            return Plotly.restyle(gd, {'marker.line.width': 0});
        })
        .then(function() {
            expect(obj().hasAlpha).toBe(true);
            // a half-transparent fill keeps the trace transparent
            return Plotly.restyle(gd, {'marker.color': 'rgba(255,0,0,0.5)', 'marker.line.width': 2});
        })
        .then(function() {
            expect(obj().hasAlpha).toBe(true);
        })
        .then(done, done.fail);
    });
});

describe('regl-scatter2d {x, y} positions', function() {
    var createScatter = require('regl-scatter2d');
    var gd, regl, sc, uploads, segment;

    beforeEach(function(done) {
        gd = createGraphDiv();
        segment = createScatter.xySegment;
        uploads = [];
        Plotly.newPlot(gd, [{type: 'scattergl', mode: 'markers', x: [0, 1], y: [0, 1]}]).then(function() {
            regl = gd._fullLayout._glcanvas.data()[0].regl;
            sc = createScatter(regl);
            ['bufferData', 'bufferSubData'].forEach(function(name) {
                var orig = WebGLRenderingContext.prototype[name];
                spyOn(WebGLRenderingContext.prototype, name).and.callFake(function() {
                    var d = arguments[name === 'bufferData' ? 1 : 2];
                    if(d instanceof Float32Array && d.byteLength) uploads.push(d.byteLength);
                    return orig.apply(this, arguments);
                });
            });
        }).then(done, done.fail);
    });
    afterEach(function() {
        createScatter.xySegment = segment;
        sc.destroy();
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function opts(x, y, a, b, rev) {
        return {positions: {x: x.subarray(a, b), y: y.subarray(a, b), count: b - a, rev: rev}, size: 5, color: 'red'};
    }
    function sum() { return uploads.reduce(function(a, b) { return a + b; }, 0); }

    it('uploads the views of one buffer once per axis, and the same bytes never again', function() {
        var X = f32(1500, 21);
        var Y = f32(1500, 22);
        sc.update([opts(X, Y, 0, 500), opts(X, Y, 500, 1000)]);
        expect(uploads).toEqual([4000, 4000]);

        // new view objects of the same bytes, then the two groups in the other order
        uploads = [];
        sc.update([opts(X, Y, 0, 500), opts(X, Y, 500, 1000)]);
        sc.update([opts(X, Y, 500, 1000), opts(X, Y, 0, 500)]);
        sc.update([{color: 'blue'}, {size: 3}]);
        expect(uploads).toEqual([]);

        // a view of bytes not held: the segment is uploaded with them
        sc.update([opts(X, Y, 500, 1000), opts(X, Y, 1000, 1500)]);
        expect(uploads).toEqual([6000, 6000]);

        // a new revision of the same arrays
        uploads = [];
        sc.update([opts(X, Y, 500, 1000, 2), opts(X, Y, 1000, 1500, 2)]);
        expect(sum()).toBe(8000);
    });

    it('uploads by segment, never more than the segment size at once', function() {
        createScatter.xySegment = 1024;
        var X = f32(1000, 23);
        var Y = f32(1000, 24);
        sc.update([opts(X, Y, 0, 1000)]);
        // 4,000 bytes per axis in cells of 1,024
        expect(uploads.length).toBe(8);
        expect(Math.max.apply(null, uploads)).toBe(1024);
        expect(sum()).toBe(8000);

        // a view inside the bytes held uploads nothing, and the cells it leaves are released
        uploads = [];
        sc.update([opts(X, Y, 100, 300)]);
        sc.update([opts(X, Y, 0, 1000)]);
        expect(sum()).toBe(2 * (1024 + 928));
    });
});
