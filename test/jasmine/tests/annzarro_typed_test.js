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

    it('builds Float32 positions for Float32 x and y of a markers-only trace, and lazy ids', function(done) {
        var x = f32(1000, 1);
        var y = f32(1000, 2);
        Plotly.newPlot(gd, [trace(x, y)])
        .then(function() {
            var t = stash(0);
            expect(t.positions instanceof Float32Array).toBe(true);
            expect(t.positions.length).toBe(2000);
            expect(t.positions[0]).toBe(x[0]);
            expect(t.positions[1]).toBe(y[0]);
            expect(t.ids instanceof Uint32Array).toBe(true);
            expect(t.ids[999]).toBe(999);
            // the group holds the same array, with no fract32 half
            expect(groups()[0].positions).toBe(t.positions);
            expect(groups()[0].fractZero).toBe(true);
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

    it('reuses positions and GPU buffers across moveTraces and restyle', function(done) {
        var a = [f32(500, 5), f32(500, 6)];
        var b = [f32(500, 7), f32(500, 8)];
        var posA, posB;
        var uploads = [];
        var bd = WebGLRenderingContext.prototype.bufferData;
        spyOn(WebGLRenderingContext.prototype, 'bufferData').and.callFake(function(t, d) {
            if(d && d.byteLength !== undefined) uploads.push(d.byteLength);
            return bd.apply(this, arguments);
        });
        // the position buffers of these traces hold 500 points x 8 bytes
        function positionUploads() {
            return uploads.filter(function(n) { return n >= 4000; }).length;
        }
        Plotly.newPlot(gd, [trace(a[0], a[1]), trace(b[0], b[1])])
        .then(function() {
            expect(positionUploads()).toBeGreaterThan(0);
            posA = stash(0).positions;
            posB = stash(1).positions;
            uploads = [];
            return Plotly.moveTraces(gd, [0], [1]);
        })
        .then(function() {
            expect(stash(1).positions).toBe(posA);
            expect(stash(0).positions).toBe(posB);
            expect(positionUploads()).toBe(0);
            uploads = [];
            return Plotly.restyle(gd, {'marker.color': 'red'}, [1]);
        })
        .then(function() {
            expect(stash(1).positions).toBe(posA);
            expect(positionUploads()).toBe(0);
            uploads = [];
            // new data arrays: new positions, uploaded
            return Plotly.restyle(gd, {x: [f32(500, 9)]}, [1]);
        })
        .then(function() {
            expect(stash(1).positions).not.toBe(posA);
            expect(stash(1).positions[0]).toBe(gd.data[1].x[0]);
            expect(positionUploads()).toBe(1);
        })
        .then(done, done.fail);
    });

    it('a new datarevision gives new positions for the same arrays', function(done) {
        var x = f32(100, 10);
        var y = f32(100, 11);
        var pos;
        Plotly.newPlot(gd, [trace(x, y)], {datarevision: 1})
        .then(function() {
            pos = stash(0).positions;
            x[0] = 0.5;
            return Plotly.react(gd, [trace(x, y)], {datarevision: 2});
        })
        .then(function() {
            expect(stash(0).positions).not.toBe(pos);
            expect(stash(0).positions[0]).toBe(0.5);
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
