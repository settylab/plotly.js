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
