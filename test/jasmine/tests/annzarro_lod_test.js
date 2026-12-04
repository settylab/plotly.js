var Plotly = require('../../../lib/index');
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

// AnnZarro: level of detail at draw time (ANNZARRO_CHANGES.md)

function f32(n, seed) {
    var a = new Float32Array(n);
    var s = seed;
    for(var i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

function trace(n, seed, extra) {
    var t = {type: 'scattergl', mode: 'markers', x: f32(n, seed), y: f32(n, seed + 1), marker: {size: 6}};
    for(var k in extra) t[k] = extra[k];
    return t;
}

// what the regl context of the graph is asked to draw
function watch(gd) {
    var gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
    var log = {elements: [], arrays: [], indexUploads: 0};
    var de = gl.drawElements;
    var da = gl.drawArrays;
    var bd = gl.bufferData;
    gl.drawElements = function(mode, count, type) {
        log.elements.push([mode, count, type]);
        return de.apply(gl, arguments);
    };
    gl.drawArrays = function(mode, first, count) {
        log.arrays.push([mode, first, count]);
        return da.apply(gl, arguments);
    };
    gl.bufferData = function(target) {
        if(target === gl.ELEMENT_ARRAY_BUFFER) log.indexUploads++;
        return bd.apply(gl, arguments);
    };
    log.gl = gl;
    log.reset = function() { log.elements = []; log.arrays = []; log.indexUploads = 0; };
    log.restore = function() { gl.drawElements = de; gl.drawArrays = da; gl.bufferData = bd; };
    return log;
}

describe('regl-scatter2d level of detail draws', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function scatter() { return gd._fullLayout._plots.xy._scene.scatter2d; }

    it('counts the points of the groups, with groups left out and counts replaced', function(done) {
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
        .then(function() {
            var sc = scatter();
            expect(sc.lodCount()).toBe(1751);
            expect(sc.lodCount([false, true])).toBe(1250);
            expect(sc.lodCount(null, [100])).toBe(851);
            expect(sc.lodCount([true], [100, 1])).toBe(251);
        })
        .then(done, done.fail);
    });

    it('draws every k-th point of every group through one shared index buffer', function(done) {
        var log;
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
        .then(function() {
            var sc = scatter();
            log = watch(gd);
            sc.drawStride(4);
            expect(log.elements).toEqual([
                [log.gl.POINTS, 250, log.gl.UNSIGNED_INT],
                [log.gl.POINTS, 126, log.gl.UNSIGNED_INT],
                [log.gl.POINTS, 63, log.gl.UNSIGNED_INT]
            ]);
            expect(log.arrays.length).toBe(0);
            expect(log.indexUploads).toBe(1);

            // the same stride again: the index buffer is kept; a group left out is not drawn
            log.reset();
            sc.drawStride(4, [false, true]);
            expect(log.elements.map(function(e) { return e[1]; })).toEqual([250, 63]);
            expect(log.indexUploads).toBe(0);

            // another stride: a new index buffer
            log.reset();
            sc.drawStride(8);
            expect(log.elements.map(function(e) { return e[1]; })).toEqual([125, 63, 32]);
            expect(log.indexUploads).toBe(1);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('draws the full picture in parts, in order, cutting inside a group', function(done) {
        var log;
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
        .then(function() {
            var sc = scatter();
            log = watch(gd);
            var at = {g: 0, off: 0};
            expect(sc.drawRange(at, 700)).toBe(false);
            expect(at).toEqual({g: 0, off: 700});
            expect(sc.drawRange(at, 700)).toBe(false);
            expect(at).toEqual({g: 1, off: 400});
            expect(sc.drawRange(at, 700)).toBe(true);
            expect(log.arrays).toEqual([
                [log.gl.POINTS, 0, 700],
                [log.gl.POINTS, 700, 300], [log.gl.POINTS, 0, 400],
                [log.gl.POINTS, 400, 101], [log.gl.POINTS, 0, 250]
            ]);
            expect(log.elements.length).toBe(0);

            // a group left out, and the whole picture in one part
            log.reset();
            expect(sc.drawRange({g: 0, off: 0}, Infinity, [false, true])).toBe(true);
            expect(log.arrays).toEqual([[log.gl.POINTS, 0, 1000], [log.gl.POINTS, 0, 250]]);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('draws a group that lies in several GPU segments piece by piece, with the pixels of the plain draws', function(done) {
        var createScatter = require('regl-scatter2d');
        var segment = createScatter.xySegment;
        var gl, sc, plain, strided, log;
        function read() {
            var px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
        }
        function clear() {
            gd._fullLayout._glcanvas.each(function(d) { if(d.regl) d.regl.clear({color: true, depth: true}); });
        }
        function every(n, k) {
            var out = [];
            for(var i = 0; i < n; i += k) out.push(i);
            return out;
        }
        // 1,024 points per segment: 3 pieces and 2 pieces
        createScatter.xySegment = 4096;
        Plotly.newPlot(gd, [
            trace(3000, 1, {marker: {size: 9, opacity: 0.6, color: 'red'}}),
            trace(1500, 3, {marker: {size: 9, opacity: 0.6, color: 'blue'}})
        ], {width: 400, height: 300, xaxis: {range: [0, 1]}, yaxis: {range: [0, 1]}})
        .then(function() {
            sc = scatter();
            gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
            expect(sc.groups[0].pieces.length).toBe(3);
            expect(sc.groups[1].pieces.length).toBe(2);
            plain = read();

            // in parts of 700 points
            clear();
            log = watch(gd);
            var at = {g: 0, off: 0};
            while(!sc.drawRange(at, 700));
            expect(log.arrays.map(function(a) { return [a[1], a[2]]; })).toEqual([
                [0, 700],
                [700, 324], [0, 376],
                [376, 648], [0, 52],
                [52, 700],
                [752, 200], [0, 500],
                [500, 524], [0, 176],
                [176, 300]
            ]);
            log.restore();
            expect(read()).toEqual(plain);

            // every 5th point: the plain draw of those elements, and drawStride
            clear();
            sc.draw(every(3000, 5), every(1500, 5));
            strided = read();
            clear();
            log = watch(gd);
            sc.drawStride(5);
            // pieces of 1024, 1024, 952 and 1024, 476 points; the second starts at its point 1 (1025 in the group)
            expect(log.elements.map(function(e) { return e[1]; })).toEqual([205, 205, 190, 205, 95]);
            expect(log.indexUploads).toBe(1);
            log.restore();
            expect(read()).toEqual(strided);
        })
        .then(function() { createScatter.xySegment = segment; }, function(e) { createScatter.xySegment = segment; throw e; })
        .then(done, done.fail);
    });

    it('draws the same pixels in parts as the plain draw does', function(done) {
        var gl, full, parts;
        function read() {
            var px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
        }
        function clear() {
            gd._fullLayout._glcanvas.each(function(d) { if(d.regl) d.regl.clear({color: true, depth: true}); });
        }
        Plotly.newPlot(gd, [
            trace(3000, 1, {marker: {size: 9, opacity: 0.6, color: 'red'}}),
            trace(3000, 3, {marker: {size: 9, opacity: 0.6, color: 'blue'}}),
            trace(3000, 5, {marker: {size: 12, symbol: 'square', color: 'green'}})
        ], {width: 400, height: 300})
        .then(function() {
            var sc = scatter();
            gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
            full = read();
            clear();
            var at = {g: 0, off: 0};
            var n = 0;
            while(!sc.drawRange(at, 1234)) n++;
            expect(n).toBe(7);
            parts = read();
            var diff = 0;
            var drawn = 0;
            for(var i = 0; i < full.length; i++) {
                if(full[i] !== parts[i]) diff++;
                if(full[i]) drawn++;
            }
            expect(drawn).toBeGreaterThan(10000);
            expect(diff).toBe(0);
        })
        .then(done, done.fail);
    });
});

describe('scattergl scene.hidden', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function scene() { return gd._fullLayout._plots.xy._scene; }
    function counts(log) { return log.arrays.map(function(a) { return a[2]; }); }

    it('leaves hidden traces out of the draw, in place, until the next calc', function(done) {
        var log;
        var uploads = 0;
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
        .then(function() {
            log = watch(gd);
            var bd = log.gl.bufferData;
            log.gl.bufferData = function(target) {
                if(target === log.gl.ARRAY_BUFFER) uploads++;
                return bd.apply(log.gl, arguments);
            };
            expect(scene().hidden).toEqual([]);
            expect(scene().visibleCount).toEqual([]);

            scene().setHidden({1: true});
            expect(counts(log)).toEqual([1000, 250]);
            expect(uploads).toBe(0);
            expect(scene().hidden[1]).toBe(true);
            expect(gd.calcdata.length).toBe(3);

            // a pan draws the same two
            log.reset();
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            expect(counts(log)).toEqual([1000, 250]);

            log.reset();
            uploads = 0;
            scene().setHidden({1: false, 2: true});
            expect(counts(log)).toEqual([1000, 501]);
            expect(uploads).toBe(0);

            // a calc starts again with nothing hidden
            log.reset();
            return Plotly.restyle(gd, 'marker.size', 7);
        })
        .then(function() {
            expect(scene().hidden).toEqual([]);
            expect(counts(log)).toEqual([1000, 501, 250]);
            log.restore();
        })
        .then(done, done.fail);
    });
});
