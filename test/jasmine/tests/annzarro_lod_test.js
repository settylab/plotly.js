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

describe('scattergl layout.lod', function() {
    var gd;
    var events;

    beforeEach(function() {
        gd = createGraphDiv();
        events = [];
    });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    var LOD = {minpoints: 1000, budget: 500, maxstride: 64, settle: 30};
    function data() { return [trace(1000, 1), trace(501, 3), trace(250, 5)]; }
    function layout(lod, extra) {
        var l = {width: 400, height: 300, lod: JSON.parse(JSON.stringify(lod))};
        for(var k in extra) l[k] = extra[k];
        return l;
    }
    function scene() { return gd._fullLayout._plots.xy._scene; }
    function listen() {
        gd.on('plotly_lod', function(e) { events.push(e); });
    }
    function plot(d, l, config) {
        return Plotly.newPlot(gd, d, l, config).then(listen);
    }
    function states() { return events.map(function(e) { return e.state + ':' + e.reason; }); }
    // resolves when the scene reaches `state`
    function when(state) {
        return new Promise(function(resolve, reject) {
            var t0 = Date.now();
            (function poll() {
                if(scene().lod.state === state) resolve();
                else if(Date.now() - t0 > 3000) reject(new Error('never ' + state + ', still ' + scene().lod.state));
                else setTimeout(poll, 5);
            })();
        });
    }
    function clear() {
        gd._fullLayout._glcanvas.each(function(d) { if(d.regl) d.regl.clear({color: true, depth: true}); });
    }
    function pixels() {
        var gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
        var px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }
    function differ(a, b) {
        var n = 0;
        for(var i = 0; i < a.length; i++) if(a[i] !== b[i]) n++;
        return n;
    }

    it('is off without layout.lod: the draws of before, no event, no layout key', function(done) {
        var log;
        Plotly.newPlot(gd, data(), {width: 400, height: 300})
        .then(function() {
            listen();
            expect(gd._fullLayout.lod).toBeUndefined();
            expect(scene().lod.state).toBe('off');
            log = watch(gd);
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([1000, 501, 250]);
            expect(log.elements.length).toBe(0);
            expect(events.length).toBe(0);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('previews every k-th point, then draws the full picture, and says so', function(done) {
        var log, full;
        plot(data(), layout(LOD))
        .then(function() {
            // 1751 points, budget 500: every 4th
            expect(gd._fullLayout.lod).toEqual({minpoints: 1000, budget: 500, maxstride: 64, settle: 30, slice: 5000000, edits: 'hold'});
            expect(scene().lod.state).toBe('preview');
            expect(scene().lod.stride).toBe(4);
            expect(scene().lod.total).toBe(1751);
            expect(scene().lod.shown).toBe(438);
            log = watch(gd);
            return when('full');
        })
        .then(function() {
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([1000, 501, 250]);
            expect(states()).toEqual(['full:settle']);
            expect(events[0]).toEqual({subplot: 'xy', state: 'full', stride: 4, shown: 1751, total: 1751, reason: 'settle'});
            full = pixels();

            // an edit: a preview through the index buffer, then the same full picture
            log.reset();
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            expect(log.elements.map(function(e) { return e[1]; })).toEqual([250, 126, 63]);
            expect(log.arrays.length).toBe(0);
            expect(events[1]).toEqual({subplot: 'xy', state: 'preview', stride: 4, shown: 438, total: 1751, reason: 'plot'});
            return when('full');
        })
        .then(function() {
            expect(states()).toEqual(['full:settle', 'preview:plot', 'full:settle']);
            log.restore();
            full = pixels();
            // the picture without the level of detail
            return Plotly.relayout(gd, {'lod.minpoints': 0});
        })
        .then(function() {
            expect(scene().lod.state).toBe('full');
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            expect(scene().lod.state).toBe('off');
            expect(differ(full, pixels())).toBe(0);
        })
        .then(done, done.fail);
    });

    it('draws a preview with the alpha of the points it leaves out, so it covers about what the full picture covers', function(done) {
        // 8000 points of opacity 0.1 over one another, every 16th in the preview
        var d = [trace(4000, 11, {marker: {size: 12, color: 'black', opacity: 0.1}}), trace(4000, 13, {marker: {size: 12, color: ['black'].concat(new Array(3999).fill('black')), opacity: 0.1}})];
        var prev, full;
        function coverage(px) {
            var sum = 0;
            for(var i = 3; i < px.length; i += 4) sum += px[i];
            return sum / (px.length / 4);
        }
        plot(d, layout({minpoints: 1000, budget: 500, maxstride: 64, settle: 30}))
        .then(function() {
            expect(scene().lod.state).toBe('preview');
            expect(scene().lod.stride).toBe(16);
            prev = coverage(pixels());
            return when('full');
        })
        .then(function() {
            full = coverage(pixels());
            expect(full).toBeGreaterThan(20);
            // without the compensation a sixteenth of the points covers about a tenth of that
            expect(prev / full).toBeGreaterThan(0.8);
            expect(prev / full).toBeLessThan(1.15);
        })
        .then(done, done.fail);
    });

    it('restarts the wait with each draw request and settles once; a drag gives reason range', function(done) {
        function drag(i) {
            scene().update({range: [0.01 * i, 0.01 * i, 0.5, 0.5]});
            clear();
            scene().draw();
        }
        plot(data(), layout(LOD))
        .then(function() { return when('full'); })
        .then(function() {
            events.length = 0;
            drag(1);
            drag(2);
            return new Promise(function(r) { setTimeout(r, 15); });
        })
        .then(function() {
            drag(3);
            expect(scene().lod.state).toBe('preview');
            return when('full');
        })
        .then(function() {
            expect(states()).toEqual(['preview:range', 'full:settle']);
        })
        .then(done, done.fail);
    });

    it('draws in full at once on settle()', function(done) {
        var log;
        plot(data(), layout({minpoints: 1000, budget: 500, settle: 100000}))
        .then(function() {
            expect(scene().lod.state).toBe('preview');
            log = watch(gd);
            scene().lod.settle();
            expect(scene().lod.state).toBe('full');
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([1000, 501, 250]);
            expect(states()).toEqual(['full:settle']);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('counts visible points only: hidden traces and visibleCount', function(done) {
        plot(data(), layout({minpoints: 800, budget: 500, settle: 100000}))
        .then(function() {
            expect(scene().lod.total).toBe(1751);
            scene().visibleCount[0] = 100;
            clear();
            scene().draw();
            // 851 visible points: every 2nd
            expect(scene().lod.total).toBe(851);
            expect(scene().lod.stride).toBe(2);
            expect(events[events.length - 1]).toEqual({subplot: 'xy', state: 'preview', stride: 2, shown: 426, total: 851, reason: 'plot'});
            scene().setHidden({1: true});
            // 350 visible points: under minpoints, every point is drawn
            expect(scene().lod.total).toBe(350);
            expect(scene().lod.state).toBe('off');
        })
        .then(done, done.fail);
    });

    it('stays off below minpoints, in a static plot, with lines, a selection or a second subplot', function(done) {
        plot(data(), layout({minpoints: 5000, budget: 500}))
        .then(function() {
            expect(scene().lod.state).toBe('off');
            var d = data();
            d[1].mode = 'lines+markers';
            return plot(d, layout(LOD));
        })
        .then(function() {
            expect(scene().lod.state).toBe('off');
            var d = data();
            d[0].selectedpoints = [1, 2, 3];
            return plot(d, layout(LOD));
        })
        .then(function() {
            expect(scene().lod.state).toBe('off');
            var d = data();
            d[2].xaxis = 'x2';
            d[2].yaxis = 'y2';
            return plot(d, layout(LOD, {grid: {rows: 1, columns: 2, pattern: 'independent'}}));
        })
        .then(function() {
            expect(scene().lod.state).toBe('off');
            expect(gd._fullLayout._plots.x2y2._scene.lod.state).toBe('off');
            expect(events.length).toBe(0);
            // a big single trace is drawn in a preview like any other
            return plot([trace(120000, 7)], layout({minpoints: 1000, budget: 50000, settle: 100000}));
        })
        .then(function() {
            expect(scene().lod.state).toBe('preview');
            expect(scene().lod.stride).toBe(4);
            return plot(data(), layout(LOD), {staticPlot: true});
        })
        .then(function() {
            expect(scene().lod.state).toBe('off');
        })
        .then(done, done.fail);
    });

    it('leaves nothing pending after a purge during a preview', function(done) {
        plot(data(), layout(LOD))
        .then(function() {
            expect(scene().lod.state).toBe('preview');
            Plotly.purge(gd);
            return new Promise(function(r) { setTimeout(r, 80); });
        })
        .then(function() {
            expect(events.length).toBe(0);
        })
        .then(done, done.fail);
    });

    it('ignores the late context loss of a released canvas, and settles the new plot', function(done) {
        var old;
        plot(data(), layout(LOD))
        .then(function() {
            old = gd.querySelector('.gl-canvas-context');
            Plotly.purge(gd);
            return plot(data(), layout(LOD));
        })
        .then(function() {
            expect(gd.querySelector('.gl-canvas-context')).not.toBe(old);
            expect(scene().lod.state).toBe('preview');
            // the browser reports the loss of the old context a task later, through Plotly's listener on that canvas
            old.dispatchEvent(new Event('webglcontextlost'));
            return when('full');
        })
        .then(function() {
            expect(states()).toEqual(['full:settle']);
        })
        .then(done, done.fail);
    });

    // the full picture in parts
    var PARTS = {minpoints: 1000, budget: 500, maxstride: 64, settle: 40, slice: 400};
    function glOf() { return gd._fullLayout._glcanvas.data()[0].regl._gl; }
    function canvas() { return gd.querySelector('.gl-canvas-context'); }
    function cover() { return gd.querySelector('.gl-lod-cover'); }
    function wait(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
    // a timer query whose result comes when the spec says so (null: the extension is missing)
    function fakeTimer(missing) {
        var gl = glOf();
        var orig = gl.getExtension;
        var f = {
            available: false, begun: 0, deleted: 0,
            QUERY_RESULT_AVAILABLE_EXT: 1, TIME_ELAPSED_EXT: 2,
            createQueryEXT: function() { return {}; },
            deleteQueryEXT: function() { f.deleted++; },
            beginQueryEXT: function() { f.begun++; },
            endQueryEXT: function() {},
            getQueryObjectEXT: function() { return f.available; }
        };
        gl.getExtension = function(name) {
            return name === 'EXT_disjoint_timer_query' ? (missing ? null : f) : orig.call(gl, name);
        };
        f.restore = function() { gl.getExtension = orig; };
        return f;
    }

    it('draws the full picture in parts under a copy of the preview, each part when the GPU has finished the last', function(done) {
        var log, timer, full;
        plot(data(), layout(PARTS))
        .then(function() {
            timer = fakeTimer();
            log = watch(gd);
            return wait(200);
        })
        .then(function() {
            // the first part is out and its query is pending: nothing more is issued
            expect(timer.begun).toBe(1);
            expect(log.arrays).toEqual([[log.gl.POINTS, 0, 400]]);
            expect(scene().lod.state).toBe('preview');
            // the canvas is not shown while it holds a part; the copy of the preview is
            expect(canvas().style.visibility).toBe('hidden');
            expect(cover().style.display).toBe('');
            expect(cover().width).toBe(canvas().width);
            expect(cover().height).toBe(canvas().height);
            expect(cover().style.width).toBe(canvas().style.width);
            timer.available = true;
            return when('full');
        })
        .then(function() {
            expect(log.arrays).toEqual([
                [log.gl.POINTS, 0, 400],
                [log.gl.POINTS, 400, 400],
                [log.gl.POINTS, 800, 200], [log.gl.POINTS, 0, 200],
                [log.gl.POINTS, 200, 301], [log.gl.POINTS, 0, 99],
                [log.gl.POINTS, 99, 151]
            ]);
            expect(timer.begun).toBe(5);
            expect(canvas().style.visibility).toBe('');
            expect(cover().style.display).toBe('none');
            expect(cover().width).toBe(0);
            expect(states()).toEqual(['full:settle']);
            timer.restore();
            log.restore();
            full = pixels();
            return Plotly.relayout(gd, {'lod.minpoints': 0});
        })
        .then(function() {
            clear();
            scene().draw();
            expect(scene().lod.state).toBe('off');
            expect(differ(full, pixels())).toBe(0);
        })
        .then(done, done.fail);
    });

    it('waits for the GPU with readPixels when there is no timer query', function(done) {
        var gl, rp;
        var reads = 0;
        plot(data(), layout(PARTS))
        .then(function() {
            fakeTimer(true);
            gl = glOf();
            rp = gl.readPixels;
            gl.readPixels = function(x, y, w, h) {
                if(w === 1 && h === 1) reads++;
                return rp.apply(gl, arguments);
            };
            return when('full');
        })
        .then(function() {
            // five parts, a wait after each but the last
            expect(reads).toBe(4);
            expect(canvas().style.visibility).toBe('');
            gl.readPixels = rp;
        })
        .then(done, done.fail);
    });

    it('drops the parts that are left when a draw is asked for, and previews again', function(done) {
        var log, timer;
        plot(data(), layout(PARTS))
        .then(function() {
            timer = fakeTimer();
            return wait(200);
        })
        .then(function() {
            expect(timer.begun).toBe(1);
            log = watch(gd);
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            // the preview is on the canvas, shown; the pending query is let go
            expect(log.elements.map(function(e) { return e[1]; })).toEqual([250, 126, 63]);
            expect(log.arrays.length).toBe(0);
            expect(canvas().style.visibility).toBe('');
            expect(cover().style.display).toBe('none');
            expect(timer.deleted).toBe(1);
            expect(scene().lod.state).toBe('preview');
            timer.available = true;
            return when('full');
        })
        .then(function() {
            // one full picture, from its start
            expect(log.arrays.length).toBe(7);
            expect(log.arrays[0]).toEqual([log.gl.POINTS, 0, 400]);
            expect(states()).toEqual(['full:settle']);
            timer.restore();
            log.restore();
        })
        .then(done, done.fail);
    });

    it('settles, loses its context or is purged in the middle of the parts with nothing left pending', function(done) {
        var log, timer;
        plot(data(), layout(PARTS))
        .then(function() {
            timer = fakeTimer();
            return wait(200);
        })
        .then(function() {
            log = watch(gd);
            scene().lod.settle();
            expect(scene().lod.state).toBe('full');
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([1000, 501, 250]);
            expect(canvas().style.visibility).toBe('');
            timer.available = true;
            return wait(100);
        })
        .then(function() {
            expect(log.arrays.length).toBe(3);
            expect(timer.begun).toBe(1);

            // a context loss during the parts
            timer.available = false;
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.6]});
        })
        .then(function() { return wait(200); })
        .then(function() {
            expect(timer.begun).toBe(2);
            expect(canvas().style.visibility).toBe('hidden');
            // the loss of a canvas that is not this plot's (a released one) changes nothing
            gd.emit('plotly_webglcontextlost', {event: {target: document.createElement('canvas')}, layer: 'contextLayer'});
            gd.emit('plotly_webglcontextlost', {});
            expect(canvas().style.visibility).toBe('hidden');
            gd.emit('plotly_webglcontextlost', {event: {target: canvas()}, layer: 'contextLayer'});
            expect(canvas().style.visibility).toBe('');
            timer.available = true;
            return wait(100);
        })
        .then(function() {
            expect(timer.begun).toBe(2);

            // a purge during the parts
            timer.available = false;
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.7]});
        })
        .then(function() { return wait(200); })
        .then(function() {
            expect(timer.begun).toBe(3);
            expect(cover().parentNode).not.toBe(null);
            timer.restore();
            log.restore();
            Plotly.purge(gd);
            expect(gd.querySelector('.gl-lod-cover')).toBe(null);
            return wait(100);
        })
        .then(function() {
            expect(timer.begun).toBe(3);
        })
        .then(done, done.fail);
    });

    // an edit of a fully drawn plot
    it('holds the full picture through an edit: stale, then full, never a preview', function(done) {
        var log, timer, full;
        plot(data(), layout(PARTS))
        .then(function() { return when('full'); })
        .then(function() {
            events.length = 0;
            timer = fakeTimer();
            log = watch(gd);
            return Plotly.restyle(gd, {'marker.color': 'black'}, [0]);
        })
        .then(function() {
            // the new full picture is drawn at once, in one draw, on the hidden canvas
            expect(scene().lod.state).toBe('stale');
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([1000, 501, 250]);
            expect(log.elements.length).toBe(0);
            expect(canvas().style.visibility).toBe('hidden');
            expect(cover().style.display).toBe('');
            expect(events[0]).toEqual({subplot: 'xy', state: 'stale', stride: 4, shown: 1751, total: 1751, reason: 'plot'});
            return wait(100);
        })
        .then(function() {
            expect(scene().lod.state).toBe('stale');
            // a second edit during the hold: still held, drawn again, no event
            log.reset();
            return Plotly.moveTraces(gd, 2, 0);
        })
        .then(function() {
            expect(scene().lod.state).toBe('stale');
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([250, 1000, 501]);
            expect(canvas().style.visibility).toBe('hidden');
            expect(timer.deleted).toBe(1);
            timer.available = true;
            return when('full');
        })
        .then(function() {
            expect(states()).toEqual(['stale:plot', 'full:settle']);
            expect(canvas().style.visibility).toBe('');
            expect(cover().style.display).toBe('none');
            timer.restore();
            log.restore();
            full = pixels();
            return Plotly.relayout(gd, {'lod.minpoints': 0});
        })
        .then(function() {
            clear();
            scene().draw();
            expect(differ(full, pixels())).toBe(0);
        })
        .then(done, done.fail);
    });

    it('holds for setHidden, previews for another view, and a view change ends a hold', function(done) {
        var log, timer;
        plot(data(), layout(PARTS))
        .then(function() { return when('full'); })
        .then(function() {
            events.length = 0;
            timer = fakeTimer();
            log = watch(gd);
            // 1250 visible points: every 4th
            scene().setHidden({1: true});
            expect(scene().lod.state).toBe('stale');
            expect(log.arrays.map(function(a) { return a[2]; })).toEqual([1000, 250]);
            expect(canvas().style.visibility).toBe('hidden');

            // a zoom during the hold: the copy goes, a preview is drawn
            log.reset();
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(function() {
            expect(scene().lod.state).toBe('preview');
            expect(log.elements.map(function(e) { return e[1]; })).toEqual([250, 63]);
            expect(canvas().style.visibility).toBe('');
            expect(cover().style.display).toBe('none');
            timer.available = true;
            return when('full');
        })
        .then(function() {
            expect(states()).toEqual(['stale:plot', 'preview:plot', 'full:settle']);
            // a drag of a fully drawn plot previews
            events.length = 0;
            scene().update({range: [0.1, 0.1, 0.5, 0.5]});
            require('../../../src/lib/clear_gl_canvases')(gd);
            scene().draw();
            expect(scene().lod.state).toBe('preview');
            expect(canvas().style.visibility).toBe('');
            expect(events[0].reason).toBe('range');
            return when('full');
        })
        .then(function() {
            // a clear that no draw follows: the copy does not stay
            require('../../../src/lib/clear_gl_canvases')(gd);
            expect(canvas().style.visibility).toBe('hidden');
            return wait(30);
        })
        .then(function() {
            expect(canvas().style.visibility).toBe('');
            expect(cover().style.display).toBe('none');
            timer.restore();
            log.restore();
        })
        .then(done, done.fail);
    });

    it('previews an edit with edits: preview, and holds again with edits: hold', function(done) {
        var log;
        var lod = {minpoints: 1000, budget: 500, settle: 40, slice: 400, edits: 'preview'};
        plot(data(), layout(lod))
        .then(function() { return when('full'); })
        .then(function() {
            events.length = 0;
            log = watch(gd);
            return Plotly.restyle(gd, {'marker.color': 'black'}, [0]);
        })
        .then(function() {
            expect(scene().lod.state).toBe('preview');
            expect(log.elements.length).toBe(3);
            expect(canvas().style.visibility).toBe('');
            return when('full');
        })
        .then(function() {
            log.reset();
            return Plotly.relayout(gd, {'lod.edits': 'hold'});
        })
        .then(function() {
            // setting it draws nothing
            expect(log.arrays.length + log.elements.length).toBe(0);
            expect(gd._fullLayout.lod.edits).toBe('hold');
            return Plotly.restyle(gd, {'marker.color': 'red'}, [0]);
        })
        .then(function() {
            expect(log.elements.length).toBe(0);
            expect(log.arrays.length).toBe(3);
            return when('full');
        })
        .then(function() {
            expect(states()).toEqual(['preview:plot', 'full:settle', 'stale:plot', 'full:settle']);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('waits with readPixels for a held edit when there is no timer query', function(done) {
        plot(data(), layout(PARTS))
        .then(function() { return when('full'); })
        .then(function() {
            events.length = 0;
            fakeTimer(true);
            return Plotly.restyle(gd, {'marker.color': 'black'}, [0]);
        })
        .then(function() {
            expect(scene().lod.state).toBe('full');
            expect(states()).toEqual(['stale:plot', 'full:settle']);
            expect(canvas().style.visibility).toBe('');
        })
        .then(done, done.fail);
    });

    it('draws every point for an image', function(done) {
        plot(data(), layout({minpoints: 1000, budget: 500, settle: 100000}))
        .then(function() { return Plotly.toImage(gd, {format: 'png', width: 400, height: 300}); })
        .then(function(url) {
            expect(url.length).toBeGreaterThan(1000);
            expect(scene().lod.state).toBe('preview');
        })
        .then(done, done.fail);
    });
});

describe('gl-scatter3d strided discs', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function trace3d(n, seed, extra) {
        var t = {type: 'scatter3d', mode: 'markers', x: f32(n, seed), y: f32(n, seed + 1), z: f32(n, seed + 2),
            marker: {size: 4, color: 'red', line: {width: 0}}};
        for(var k in extra) t[k] = extra[k];
        return t;
    }
    function glplot() { return gd._fullLayout.scene._scene.glplot; }
    function watch3d() {
        var gl = glplot().gl;
        var log = {elements: [], arrays: []};
        var de = gl.drawElements;
        var da = gl.drawArrays;
        gl.drawElements = function(mode, count, type) {
            if(mode === gl.POINTS) log.elements.push([count, type]);
            return de.apply(gl, arguments);
        };
        gl.drawArrays = function(mode, first, count) {
            if(mode === gl.POINTS) log.arrays.push(count);
            return da.apply(gl, arguments);
        };
        log.reset = function() { log.elements = []; log.arrays = []; };
        log.restore = function() { gl.drawElements = de; gl.drawArrays = da; };
        return log;
    }
    function frame() {
        glplot().dirty = true;
        glplot().redraw();
    }
    function differ3(a, b) {
        var n = 0;
        for(var i = 0; i < a.length; i++) if(a[i] !== b[i]) n++;
        return n;
    }
    function pixels() {
        var gl = glplot().gl;
        var px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }

    it('draws every k-th disc of a trace when asked, in the opaque and in the OIT passes, and all of them again after', function(done) {
        var log, full, plain, objs;
        Plotly.newPlot(gd, [trace3d(1000, 1), trace3d(501, 4, {marker: {size: 4, color: 'blue', opacity: 0.5, line: {width: 0}}})],
            {width: 400, height: 300, scene: {bgcolor: '#ffffff'}})
        .then(function() {
            objs = glplot().objects;
            expect(objs.map(function(o) { return o.lodPoints(); })).toEqual([1000, 501]);
            // no alpha to coverage: the thinned frame is compared with a full one
            objs.forEach(function(o) { o.discA2C = false; });
            log = watch3d();
            frame();
            plain = log.arrays.slice();
            expect(log.elements.length).toBe(0);
            full = pixels();
            log.reset();
            objs.forEach(function(o) { o.lodStride = 8; });
            frame();
            var gl = glplot().gl;
            // every main and OIT draw of the two traces is thinned (the pick pass, drawArrays, is not)
            var counts = log.elements.map(function(e) { return e[0]; });
            expect(counts.indexOf(125)).not.toBe(-1);
            expect(counts.indexOf(63)).not.toBe(-1);
            expect(counts.filter(function(c) { return c !== 125 && c !== 63; })).toEqual([]);
            expect(counts.length).toBeGreaterThan(2);
            log.elements.forEach(function(e) { expect(e[1]).toBe(gl.UNSIGNED_INT); });
            var thin = pixels();
            expect(differ3(full, thin)).toBeGreaterThan(1000);

            // the same stride again: no new index buffer
            var uploads = 0;
            var bd = gl.bufferData;
            gl.bufferData = function(target) {
                if(target === gl.ELEMENT_ARRAY_BUFFER) uploads++;
                return bd.apply(gl, arguments);
            };
            frame();
            expect(uploads).toBe(0);
            gl.bufferData = bd;

            log.reset();
            objs.forEach(function(o) { o.lodStride = 0; });
            frame();
            // the draws of before
            expect(log.elements.length).toBe(0);
            expect(log.arrays).toEqual(plain);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('gives a thinned OIT frame the optical depth of the discs it leaves out', function(done) {
        var objs, full, thin;
        function coverage(px) {
            var sum = 0;
            for(var i = 3; i < px.length; i += 4) sum += px[i];
            return sum / (px.length / 4);
        }
        Plotly.newPlot(gd, [trace3d(6000, 1, {marker: {size: 6, color: 'black', opacity: 0.1, line: {width: 0}}})],
            {width: 400, height: 300, scene: {bgcolor: '#ffffff'}})
        .then(function() {
            objs = glplot().objects;
            objs.forEach(function(o) { o.discA2C = false; });
            frame();
            full = coverage(pixels());
            objs.forEach(function(o) { o.lodStride = 8; });
            frame();
            thin = coverage(pixels());
            objs.forEach(function(o) { o.lodStride = 0; });
            expect(full).toBeGreaterThan(5);
            // an eighth of the discs at an eighth of the optical depth each would be 8 times lighter than the full frame
            expect(thin / full).toBeGreaterThan(0.85);
            expect(thin / full).toBeLessThan(1.15);
        })
        .then(done, done.fail);
    });

    it('never thins the pick pass, and has no discs to thin for glyph markers', function(done) {
        var log;
        Plotly.newPlot(gd, [trace3d(1000, 1), trace3d(300, 4, {marker: {size: 4, symbol: 'square'}})], {width: 400, height: 300})
        .then(function() {
            var objs = glplot().objects;
            expect(objs.map(function(o) { return o.lodPoints(); })).toEqual([1000, 0]);
            objs.forEach(function(o) { o.lodStride = 8; });
            log = watch3d();
            objs[0].drawPick({
                model: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
                view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
                projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            });
            expect(log.elements.length).toBe(0);
            expect(log.arrays).toEqual([1000]);
            log.restore();
        })
        .then(done, done.fail);
    });
});

describe('gl3d scene.lod', function() {
    var gd;
    var events;

    beforeEach(function() {
        gd = createGraphDiv();
        events = [];
    });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function trace3d(n, seed, extra) {
        var t = {type: 'scatter3d', mode: 'markers', x: f32(n, seed), y: f32(n, seed + 1), z: f32(n, seed + 2),
            marker: {size: 4, color: 'red', line: {width: 0}}};
        for(var k in extra) t[k] = extra[k];
        return t;
    }
    function data() {
        return [trace3d(1000, 1), trace3d(501, 4, {marker: {size: 4, color: 'blue', opacity: 0.5, line: {width: 0}}})];
    }
    function layout(lod) {
        var scene = {bgcolor: '#ffffff', camera: {eye: {x: 1.5, y: 1.5, z: 1.5}}};
        if(lod) scene.lod = JSON.parse(JSON.stringify(lod));
        return {width: 400, height: 300, scene: scene};
    }
    var LOD = {minpoints: 1000, budget: 200, maxstride: 64, settle: 80};
    function scene() { return gd._fullLayout.scene._scene; }
    function glplot() { return scene().glplot; }
    function wait(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
    function when(state) {
        return new Promise(function(resolve, reject) {
            var t0 = Date.now();
            (function poll() {
                if(scene().getLOD().state === state) resolve();
                else if(Date.now() - t0 > 3000) reject(new Error('never ' + state + ', still ' + scene().getLOD().state));
                else setTimeout(poll, 5);
            })();
        });
    }
    function watch3d() {
        var gl = glplot().gl;
        var log = {elements: [], arrays: []};
        var de = gl.drawElements;
        var da = gl.drawArrays;
        gl.drawElements = function(mode, count) {
            if(mode === gl.POINTS) log.elements.push(count);
            return de.apply(gl, arguments);
        };
        gl.drawArrays = function(mode, first, count) {
            if(mode === gl.POINTS) log.arrays.push(count);
            return da.apply(gl, arguments);
        };
        log.reset = function() { log.elements = []; log.arrays = []; };
        log.restore = function() { gl.drawElements = de; gl.drawArrays = da; };
        return log;
    }
    function moveCamera(x) {
        return Plotly.relayout(gd, {'scene.camera.eye': {x: x, y: 1.5, z: 1.5}});
    }
    function plot(lod, config) {
        return Plotly.newPlot(gd, data(), layout(lod), config).then(function() {
            gd.on('plotly_lod', function(e) { events.push(e); });
        });
    }

    it('thins the discs while the camera moves, with no pick pass, and draws them all at rest', function(done) {
        var log, picks;
        plot(LOD)
        .then(function() { return wait(800); })
        .then(function() {
            // at rest after the open every disc is drawn: 1501 discs, budget 200, stride 8
            expect(gd._fullLayout.scene.lod).toEqual(LOD);
            expect(scene().getLOD().state).toBe('full');
            expect(scene().getLOD().stride).toBe(8);
            expect(scene().getLOD().total).toBe(1501);
            events.length = 0;
            log = watch3d();
            picks = glplot().pickStats.draws;
            return moveCamera(1.7);
        })
        .then(function() { return when('preview'); })
        .then(function() { return wait(30); })
        .then(function() {
            expect(glplot().pickHold).toBe(true);
            expect(log.elements.length).toBeGreaterThan(1);
            expect(log.elements.filter(function(c) { return c !== 125 && c !== 63; })).toEqual([]);
            expect(log.arrays.length).toBe(0);
            expect(events[0]).toEqual({subplot: 'scene', state: 'preview', stride: 8, shown: 188, total: 1501, reason: 'camera'});
            // a second move restarts the wait
            return moveCamera(1.9);
        })
        .then(function() { return wait(40); })
        .then(function() {
            expect(scene().getLOD().state).toBe('preview');
            expect(glplot().pickStats.draws).toBe(picks);
            log.reset();
            return when('full');
        })
        .then(function() { return wait(30); })
        .then(function() {
            expect(glplot().pickHold).toBe(false);
            expect(log.arrays.indexOf(1000)).not.toBe(-1);
            expect(log.arrays.indexOf(501)).not.toBe(-1);
            expect(events.map(function(e) { return e.state + ':' + e.reason; })).toEqual(['preview:camera', 'full:settle']);
            // the pick pass follows the full frame, with every disc
            return wait(300);
        })
        .then(function() {
            expect(glplot().pickStats.draws).toBe(picks + 1);
            expect(log.elements.filter(function(c) { return c !== 125 && c !== 63; })).toEqual([]);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('draws every disc at once on settle()', function(done) {
        var log;
        plot({minpoints: 1000, budget: 200, settle: 100000})
        .then(function() { return wait(800); })
        .then(function() { return moveCamera(1.7); })
        .then(function() { return when('preview'); })
        .then(function() {
            log = watch3d();
            scene().getLOD().settle();
            expect(scene().getLOD().state).toBe('full');
            expect(log.arrays.indexOf(1000)).not.toBe(-1);
            expect(log.elements.length).toBe(0);
            log.restore();
        })
        .then(done, done.fail);
    });

    it('is off without scene.lod, below minpoints and in a static plot', function(done) {
        var log;
        plot(null)
        .then(function() { return wait(800); })
        .then(function() {
            expect(gd._fullLayout.scene.lod).toBeUndefined();
            expect(scene().getLOD().state).toBe('off');
            log = watch3d();
            return moveCamera(1.7);
        })
        .then(function() { return wait(150); })
        .then(function() {
            expect(log.elements.length).toBe(0);
            expect(log.arrays.indexOf(1000)).not.toBe(-1);
            expect(events.length).toBe(0);
            expect(glplot().pickHold).toBe(false);
            log.restore();
            return plot({minpoints: 5000, budget: 200});
        })
        .then(function() { return wait(800); })
        .then(function() { return moveCamera(1.7); })
        .then(function() { return wait(150); })
        .then(function() {
            expect(scene().getLOD().state).toBe('off');
            expect(scene().getLOD().total).toBe(1501);
            return plot(LOD, {staticPlot: true});
        })
        .then(function() {
            expect(glplot().lod).toBe(null);
        })
        .then(done, done.fail);
    });
});
