var Plotly = require('../../../lib/index');
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');
var mouseEvent = require('../assets/mouse_event');
var delay = require('../assets/delay');

// AnnZarro: the gl3d pick pass and the edits that keep positions (ANNZARRO_CHANGES.md)

function f32(n, seed) {
    var a = new Float32Array(n);
    var s = seed;
    for(var i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

function cloud(n, extra, seed) {
    seed = seed || 0;
    var t = {type: 'scatter3d', mode: 'markers', x: f32(n, 1 + seed), y: f32(n, 2 + seed), z: f32(n, 3 + seed),
        marker: {size: 10, color: 'blue', line: {width: 0}}};
    for(var k in extra) t[k] = extra[k];
    return t;
}

var LAYOUT = {width: 600, height: 400, margin: {l: 0, r: 0, t: 0, b: 0}, showlegend: false,
    scene: {camera: {eye: {x: 1.4, y: 1.2, z: 0.9}, projection: {type: 'orthographic'}}}};
var EYE2 = {x: 0.9, y: 1.6, z: 0.8};

describe('gl3d pick pass on demand', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function glplot() { return gd._fullLayout.scene._scene.glplot; }
    function draws() { return glplot().pickStats.draws; }
    function layout() { return JSON.parse(JSON.stringify(LAYOUT)); }
    // the points of the hover events of pointer moves over the cloud
    function hoverTrail() {
        var out = [];
        gd.on('plotly_hover', function(e) {
            // every frame with a hovered point emits the event again: keep the changes
            var p = e.points[0].curveNumber + ':' + e.points[0].pointNumber;
            if(out[out.length - 1] !== p) out.push(p);
        });
        return out;
    }
    function moves(list) {
        var p = Promise.resolve();
        list.forEach(function(xy) {
            p = p.then(function() { mouseEvent('mousemove', xy[0], xy[1]); }).then(delay(60));
        });
        return p;
    }
    var PATH = [[300, 200], [280, 190], [320, 215], [305, 230]];

    it('draws no pick pass in the frames of a camera change; the first pointer query draws one', function(done) {
        var n0;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(100))
        .then(function() {
            glplot().pickIdleDelay = 0;
            mouseEvent('mousemove', 300, 200);
            n0 = draws();
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(150))
        .then(function() {
            expect(draws()).toBe(n0, 'no pass in the frames after the camera change');
            mouseEvent('mousemove', 310, 205);
            expect(draws()).toBe(n0 + 1, 'the pointer query draws it');
            mouseEvent('mousemove', 320, 210);
            mouseEvent('mousemove', 290, 190);
            expect(draws()).toBe(n0 + 1, 'later queries read the same buffer');
        })
        .then(done, done.fail);
    });

    it('draws the pick pass once the scene has been at rest for pickIdleDelay', function(done) {
        var n0;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(900))
        .then(function() {
            expect(glplot().pickIdleDelay).toBe(120);
            n0 = draws();
            expect(n0).toBeGreaterThan(0);
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(900))
        .then(function() {
            expect(draws()).toBe(n0 + 1);
            mouseEvent('mousemove', 310, 205);
            expect(draws()).toBe(n0 + 1);
        })
        .then(done, done.fail);
    });

    it('draws no pick pass during a drag', function(done) {
        var n0;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(300))
        .then(function() {
            mouseEvent('mousemove', 300, 200);
            n0 = draws();
            mouseEvent('mousedown', 300, 200, {buttons: 1});
        })
        .then(delay(30))
        .then(function() { mouseEvent('mousemove', 320, 205, {buttons: 1}); })
        .then(delay(200))
        .then(function() { mouseEvent('mousemove', 340, 210, {buttons: 1}); })
        .then(delay(200))
        .then(function() {
            expect(draws()).toBe(n0, 'none while the button is held, also past the idle delay');
            mouseEvent('mouseup', 340, 210);
            expect(draws()).toBe(n0 + 1, 'the release queries the buffer');
        })
        .then(done, done.fail);
    });

    it('gives the hover points of the eager pick pass after a camera change', function(done) {
        var lazy, eager;
        Plotly.newPlot(gd, [cloud(3000), cloud(3000, {marker: {size: 10, color: 'red', line: {width: 0}}}, 7)], layout())
        .then(delay(700))
        .then(function() {
            glplot().pickIdleDelay = 0;
            lazy = hoverTrail();
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(700))
        .then(function() { return moves(PATH); })
        .then(function() {
            return Plotly.newPlot(gd, [cloud(3000), cloud(3000, {marker: {size: 10, color: 'red', line: {width: 0}}}, 7)], layout());
        })
        .then(delay(700))
        .then(function() {
            glplot().pickMode = 'eager';
            eager = hoverTrail();
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(700))
        .then(function() { return moves(PATH); })
        .then(function() {
            expect(lazy.length).toBeGreaterThan(1);
            expect(lazy).toEqual(eager);
        })
        .then(done, done.fail);
    });

    it('draws nothing and queries nothing while pickHold is set', function(done) {
        var n0, trail;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(300))
        .then(function() {
            n0 = draws();
            trail = hoverTrail();
            glplot().pickHold = true;
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(300))
        .then(function() {
            mouseEvent('mousemove', 300, 200);
        })
        .then(delay(60))
        .then(function() {
            expect(draws()).toBe(n0);
            expect(trail.length).toBe(0);
            glplot().pickHold = false;
            mouseEvent('mousemove', 305, 205);
        })
        .then(delay(60))
        .then(function() {
            expect(draws()).toBe(n0 + 1);
            expect(trail.length).toBe(1);
        })
        .then(done, done.fail);
    });

    it('draws no pick pass when every trace has hoverinfo skip', function(done) {
        var trail;
        Plotly.newPlot(gd, [cloud(3000, {hoverinfo: 'skip'}), cloud(3000, {hoverinfo: 'skip'}, 7)], layout())
        .then(delay(900))
        .then(function() {
            trail = hoverTrail();
            expect(draws()).toBe(0);
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(700))
        .then(function() { return moves(PATH); })
        .then(function() {
            expect(draws()).toBe(0);
            expect(trail.length).toBe(0);
            // a pickable trace brings the pass back
            return Plotly.restyle(gd, {hoverinfo: 'all'}, [1]);
        })
        .then(delay(300))
        .then(function() { return moves(PATH); })
        .then(function() {
            expect(draws()).toBeGreaterThan(0);
            expect(trail.length).toBeGreaterThan(0);
            trail.forEach(function(p) { expect(p.charAt(0)).toBe('1'); });
        })
        .then(done, done.fail);
    });

    it('a skip trace in a mixed scene is still drawn into the pick buffer and hides the points behind it', function(done) {
        // a wall of skip points in front of a pickable wall, seen along x
        function wall(xv, extra) {
            var t = cloud(4000, extra);
            for(var i = 0; i < 4000; i++) t.x[i] = xv;
            t.marker.size = 14;
            return t;
        }
        var L = layout();
        L.scene.camera.eye = {x: 2, y: 0, z: 0};
        var trail;
        Plotly.newPlot(gd, [wall(0), wall(1, {hoverinfo: 'skip'})], L)
        .then(delay(900))
        .then(function() {
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(draws()).toBe(1);
            expect(trail.length).toBe(0);
        })
        .then(done, done.fail);
    });

    it('hovermode false picks only when the button goes down: no hover events, plotly_click works', function(done) {
        var ev = [];
        var L = layout();
        L.scene.hovermode = false;
        Plotly.newPlot(gd, [cloud(3000)], L)
        .then(delay(900))
        .then(function() {
            ['plotly_hover', 'plotly_unhover', 'plotly_click'].forEach(function(n) {
                gd.on(n, function(e) { ev.push(n.slice(7) + (e && e.points ? ':' + e.points[0].pointNumber : '')); });
            });
            expect(glplot().pickOnPress).toBe(true);
            expect(draws()).toBe(1, 'one pass ahead of a press, once the scene is at rest');
            return moves(PATH);
        })
        .then(function() {
            expect(draws()).toBe(1, 'pointer moves query nothing');
            expect(ev).toEqual([]);
            mouseEvent('mousedown', 300, 200, {buttons: 1});
            expect(draws()).toBe(1, 'the press reads the pass that was drawn ahead');
        })
        .then(delay(100))
        .then(function() {
            expect(draws()).toBe(1);
            expect(ev.length).toBeGreaterThan(0);
            ev.forEach(function(e) { expect(e.slice(0, 6)).toBe('click:'); });
            mouseEvent('mouseup', 300, 200);
        })
        .then(delay(100))
        .then(function() {
            ev.length = 0;
            return Plotly.relayout(gd, 'scene.hovermode', 'closest');
        })
        .then(function() {
            expect(glplot().pickOnPress).toBe(false);
            return moves(PATH);
        })
        .then(function() {
            expect(ev.filter(function(e) { return e.slice(0, 6) === 'hover:'; }).length).toBeGreaterThan(0);
        })
        .then(done, done.fail);
    });

    [false, 'closest'].forEach(function(hovermode) {
        it('draws the pick pass ahead of the first click after a camera change, hovermode ' + hovermode, function(done) {
            var clicks = [];
            var L = layout();
            var EYE1 = L.scene.camera.eye;
            var n0, first;
            var reads = 0;
            L.scene.hovermode = hovermode;
            // the pick passes drawn inside the handler of a press; the frame after the press emits plotly_click
            function press() {
                var n = draws();
                mouseEvent('mousedown', 300, 200, {buttons: 1});
                return draws() - n;
            }
            function release() { mouseEvent('mouseup', 300, 200); }
            // the press is at a place that holds a point with the first camera; each round leaves that camera and returns
            Plotly.newPlot(gd, [cloud(3000), cloud(3000, {marker: {size: 10, color: 'red', line: {width: 0}}}, 7)], L)
            .then(delay(900))
            .then(function() {
                gd.on('plotly_click', function(e) { clicks.push(e.points[0].curveNumber + ':' + e.points[0].pointNumber); });
                // today's path: no pass ahead, the press draws the pass in its handler
                glplot().pickIdleDelay = 0;
                return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
            })
            .then(delay(900))
            .then(function() { return Plotly.relayout(gd, 'scene.camera.eye', EYE1); })
            .then(delay(900))
            .then(function() {
                expect(press()).toBe(1, 'without a pass ahead, the press draws it');
            })
            .then(delay(100))
            .then(release)
            .then(function() {
                expect(clicks.length).toBe(1);
                first = clicks[0];
                expect(first).toBeDefined();
                glplot().pickIdleDelay = 120;
                return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
            })
            .then(delay(900))
            .then(function() {
                n0 = draws();
                var gl = glplot().gl;
                var readPixels = gl.readPixels;
                gl.readPixels = function() {
                    reads++;
                    return readPixels.apply(gl, arguments);
                };
                return Plotly.relayout(gd, 'scene.camera.eye', EYE1);
            })
            .then(delay(900))
            .then(function() {
                expect(draws()).toBe(n0 + 1, 'one pass after the scene came to rest');
                expect(reads).toBe(0, 'the pass ahead is not read back: a read-back waits for the GPU');
                expect(press()).toBe(0, 'the press draws no pick pass');
                expect(reads).toBeGreaterThan(0, 'the press reads the buffer');
            })
            .then(delay(100))
            .then(release)
            .then(function() {
                expect(draws()).toBe(n0 + 1);
                expect(clicks.length).toBe(2);
                expect(clicks[1]).toBe(first, 'the same point as without the pass ahead');
            })
            .then(done, done.fail);
        });
    });

    it('draws no pick pass ahead while a button is held, and one after the release without hover', function(done) {
        var L = layout();
        var n0;
        L.scene.hovermode = false;
        Plotly.newPlot(gd, [cloud(3000)], L)
        .then(delay(900))
        .then(function() {
            n0 = draws();
            mouseEvent('mousemove', 300, 200);
            mouseEvent('mousedown', 300, 200, {buttons: 1});
            n0 = draws();
        })
        .then(delay(30))
        .then(function() { mouseEvent('mousemove', 320, 205, {buttons: 1}); })
        .then(delay(300))
        .then(function() { mouseEvent('mousemove', 340, 210, {buttons: 1}); })
        .then(delay(300))
        .then(function() {
            expect(draws()).toBe(n0, 'none while the button is held, also past the idle delay');
            mouseEvent('mouseup', 340, 210);
            expect(draws()).toBe(n0, 'the release queries nothing');
        })
        .then(delay(900))
        .then(function() {
            expect(draws()).toBe(n0 + 1, 'one pass at rest after the rotation');
        })
        .then(done, done.fail);
    });

    it('a hover move draws no frame when the axis spikes are off, and gives the same events', function(done) {
        function run(spikes) {
            var L = layout();
            ['xaxis', 'yaxis', 'zaxis'].forEach(function(a) { L.scene[a] = {showspikes: spikes}; });
            var ev = [];
            var frames = 0;
            return Plotly.newPlot(gd, [cloud(3000)], L)
            .then(delay(900))
            .then(function() {
                var o = glplot().objects[0];
                var draw = o.draw;
                o.draw = function() {
                    frames++;
                    return draw.apply(this, arguments);
                };
                gd.on('plotly_hover', function(e) { ev.push('hover:' + e.points[0].pointNumber); });
                gd.on('plotly_unhover', function() { ev.push('unhover'); });
                gd.on('plotly_click', function(e) { ev.push('click:' + e.points[0].pointNumber); });
                return moves(PATH);
            })
            .then(function() { mouseEvent('mousedown', 305, 230, {buttons: 1}); })
            .then(delay(60))
            .then(function() { mouseEvent('mouseup', 305, 230); })
            .then(delay(60))
            .then(function() { return moves([[5, 5]]); })
            .then(function() {
                expect(document.querySelectorAll('g.hovertext').length).toBe(0);
                return {ev: ev, frames: frames};
            });
        }
        var off;
        run(false)
        .then(function(r) {
            off = r;
            expect(r.frames).toBe(0, 'no frame for the hover moves, the click and the unhover');
            expect(r.ev.length).toBeGreaterThan(PATH.length);
            expect(r.ev[r.ev.length - 1]).toBe('unhover');
            return run(true);
        })
        .then(function(on) {
            expect(on.frames).toBeGreaterThan(PATH.length - 1, 'with spikes every hover move draws a frame');
            expect(off.ev).toEqual(on.ev);
        })
        .then(done, done.fail);
    });

    it('a trace with more points than a pick id can tell apart is drawn but never picked, and says so', function(done) {
        var convert = require('../../../src/traces/scatter3d/convert');
        var Lib = require('../../../src/lib');
        var max = convert.maxPickPoints;
        expect(max).toBe(16777215);
        convert.maxPickPoints = 2000;
        spyOn(Lib, 'warn');
        var trail;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(900))
        .then(function() {
            var o = glplot().objects[0];
            expect(Lib.warn).toHaveBeenCalled();
            expect(Lib.warn.calls.argsFor(0)[0]).toMatch(/3000 points/);
            expect(o.vertexCount).toBe(3000);
            expect(o.noPick).toBe(true);
            expect(o.discConst.noPick).toBe(true);
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(trail.length).toBe(0);
            expect(draws()).toBe(0);
            Lib.warn.calls.reset();
            return Plotly.newPlot(gd, [cloud(2000)], layout());
        })
        .then(delay(900))
        .then(function() {
            expect(Lib.warn).not.toHaveBeenCalled();
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(trail.length).toBeGreaterThan(0);
            // gl-scatter3d itself gives no hit for a cloud above 2^24 - 1 points
            var o = glplot().objects[0];
            var n = o.pointCount;
            expect(o.pick({id: o.pickId, value: [0, 0, 7]})).not.toBe(null);
            o.pointCount = 16777216;
            expect(o.pick({id: o.pickId, value: [0, 0, 7]})).toBe(null);
            o.pointCount = n;
        })
        .then(function() { convert.maxPickPoints = max; }, function(e) {
            convert.maxPickPoints = max;
            throw e;
        })
        .then(done, done.fail);
    });

    it('a purge with a pending idle timer does not throw', function(done) {
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(50))
        .then(function() { return Plotly.relayout(gd, 'scene.camera.eye', EYE2); })
        .then(delay(30))
        .then(function() { Plotly.purge(gd); })
        .then(delay(300))
        .then(done, done.fail);
    });
});

describe('scatter3d positions kept across edits', function() {
    var gd;
    var N = 2000;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function scene() { return gd._fullLayout.scene._scene; }
    function obj(i) { return scene().traces[gd._fullData[i].uid].scatterPlot; }
    function layout() { return JSON.parse(JSON.stringify(LAYOUT)); }
    // bytes given to the GPU by a step
    function uploaded(step) {
        var gl = scene().glplot.gl;
        var bytes = 0;
        var bd = gl.bufferData;
        var bsd = gl.bufferSubData;
        gl.bufferData = function(t, d) {
            if(d && d.byteLength) bytes += d.byteLength;
            return bd.apply(this, arguments);
        };
        gl.bufferSubData = function(t, o, d) {
            if(d && d.byteLength) bytes += d.byteLength;
            return bsd.apply(this, arguments);
        };
        return Promise.resolve(step()).then(function() {
            gl.bufferData = bd;
            gl.bufferSubData = bsd;
            return bytes;
        });
    }
    function expectKept(step, msg) {
        var before = obj(0).flatState.kept;
        var buffer = obj(0).pointBuffer.handle;
        return uploaded(step).then(function(bytes) {
            // nothing per point (the first translucent frame makes the 24 bytes of a full-screen triangle)
            expect(bytes).toBeLessThan(100, msg);
            expect(obj(0).flatState.kept).toBe(before + 1, msg);
            expect(obj(0).pointBuffer.handle).toBe(buffer, msg);
            expect(obj(0).discActive).toBe(true, msg);
        });
    }
    function expectSent(step, atLeast, msg) {
        return uploaded(step).then(function(bytes) {
            expect(bytes).not.toBeLessThan(atLeast, msg);
            expect(obj(0).positionsMissing).toBe(false, msg);
        });
    }

    [false, true].forEach(function(skip) {
        var extra = skip ? {hoverinfo: 'skip'} : {};
        var name = skip ? ' (hoverinfo skip)' : '';

        it('colour, size, opacity and layout edits upload nothing' + name, function(done) {
            var a = cloud(N, extra);
            Plotly.newPlot(gd, [a, cloud(N, extra, 7)], layout())
            .then(function() {
                return expectKept(function() { return Plotly.restyle(gd, 'marker.color', 'red', [0]); }, 'colour');
            })
            .then(function() {
                expect(obj(0).discConst.color.slice(0, 3)).toEqual([1, 0, 0]);
                return expectKept(function() { return Plotly.restyle(gd, 'marker.size', 6); }, 'size');
            })
            .then(function() {
                expect(obj(0).discConst.size).not.toBe(10);
                return expectKept(function() { return Plotly.restyle(gd, 'marker.opacity', 0.5); }, 'opacity');
            })
            .then(function() {
                expect(obj(0).hasAlpha).toBe(true);
                return expectKept(function() { return Plotly.relayout(gd, 'scene.bgcolor', '#eee'); }, 'background');
            })
            .then(function() {
                // new view objects of the same buffer ranges are the same data
                return expectKept(function() {
                    return Plotly.restyle(gd, {x: [a.x.subarray(0)], y: [a.y.subarray(0)], z: [a.z.subarray(0)]}, [0]);
                }, 'new views');
            })
            .then(function() {
                expect(obj(0).vertexCount).toBe(N);
                expect(obj(0).points === null).toBe(skip);
            })
            .then(done, done.fail);
        });

        it('new data, a new scale, datarevision and other marker paths send the positions' + name, function(done) {
            var a = cloud(N, extra);
            var P = 12 * N;
            Plotly.newPlot(gd, [a], layout())
            .then(function() {
                return expectSent(function() { return Plotly.restyle(gd, {x: [f32(N, 99)]}, [0]); }, P, 'new array');
            })
            .then(function() {
                expect(obj(0).flatState.kept).toBe(0);
                var x2 = f32(N, 99);
                x2[0] = 3;
                return expectSent(function() { return Plotly.restyle(gd, {x: [x2]}, [0]); }, P, 'new scale');
            })
            .then(function() {
                gd.data[0].y[5] = 0.123;
                return expectSent(function() { return Plotly.relayout(gd, 'datarevision', 5); }, P, 'datarevision');
            })
            .then(function() {
                expect(obj(0).flatState.kept).toBe(0);
                return expectSent(function() { return Plotly.restyle(gd, 'marker.line.width', 2); }, P, 'outline');
            })
            .then(function() {
                expect(obj(0).discOutline).toBe(true);
                // an outlined cloud keeps nothing
                return expectSent(function() { return Plotly.restyle(gd, 'marker.color', 'green'); }, P, 'colour with outline');
            })
            .then(function() {
                return expectSent(function() { return Plotly.restyle(gd, 'marker.line.width', 0); }, P, 'outline off');
            })
            .then(function() {
                var colours = [];
                for(var i = 0; i < N; i++) colours.push(i % 2 ? 'red' : 'blue');
                return expectSent(function() { return Plotly.restyle(gd, {'marker.color': [colours]}); }, P, 'colour array');
            })
            .then(function() {
                expect(obj(0).discConst).toBe(null);
                expect(obj(0).flatState).toBe(null);
                return expectSent(function() { return Plotly.restyle(gd, 'marker.color', 'blue'); }, P, 'back to one colour');
            })
            .then(function() {
                expect(obj(0).flatState.kept).toBe(0);
                return expectSent(function() { return Plotly.restyle(gd, 'marker.symbol', 'square'); }, P, 'glyph symbol');
            })
            .then(function() {
                expect(obj(0).discActive).toBe(false);
                return expectSent(function() { return Plotly.restyle(gd, 'marker.symbol', 'circle'); }, P, 'back to discs');
            })
            .then(function() {
                expect(obj(0).discActive).toBe(true);
                return expectSent(function() {
                    return Plotly.restyle(gd, 'hoverinfo', skip ? 'all' : 'skip');
                }, skip ? 4 * N : 0, 'pick ids come and go with hoverinfo skip');
            })
            .then(function() {
                expect(obj(0).discConst.noPick).toBe(!skip);
                expect(obj(0).flatState.kept).toBe(0);
            })
            .then(done, done.fail);
        });
    });

    it('scene.datascale all: hiding a trace in the legend keeps the scale and the other positions', function(done) {
        function wide() {
            var t = cloud(N, {}, 7);
            t.x[0] = 4;
            return t;
        }
        var scale;
        var L = layout();
        L.scene.datascale = 'all';
        // the axes upload new ticks when the range changes, so this looks at the cloud's own buffers
        function expectCloudKept(step, msg) {
            var before = obj(0).flatState.kept;
            var buffer = obj(0).pointBuffer.handle;
            var update = obj(0).pointBuffer.update;
            var uploads = 0;
            obj(0).pointBuffer.update = function() {
                uploads++;
                return update.apply(this, arguments);
            };
            return Promise.resolve(step()).then(function() {
                expect(uploads).toBe(0, msg);
                expect(obj(0).flatState.kept).toBe(before + 1, msg);
                expect(obj(0).pointBuffer.handle).toBe(buffer, msg);
                obj(0).pointBuffer.update = update;
            });
        }
        Plotly.newPlot(gd, [cloud(N), wide()], L)
        .then(function() {
            scale = scene().dataScale.slice();
            expect(scale[0]).toBeCloseTo(0.25, 2);
            return expectCloudKept(function() { return Plotly.restyle(gd, 'visible', 'legendonly', [1]); }, 'hide');
        })
        .then(function() {
            expect(scene().dataScale).toEqual(scale);
            expect(scene().glplot.objects.length).toBe(1);
            return expectCloudKept(function() { return Plotly.restyle(gd, 'visible', true, [1]); }, 'show');
        })
        .then(function() {
            expect(scene().dataScale).toEqual(scale);
            expect(scene().glplot.objects.length).toBe(2);
            // the default: the visible traces set the scale
            return Plotly.newPlot(gd, [cloud(N), wide()], layout());
        })
        .then(function() {
            expect(gd._fullLayout.scene.datascale).toBe('visible');
            return expectSent(function() { return Plotly.restyle(gd, 'visible', 'legendonly', [1]); }, 12 * N, 'hide, default');
        })
        .then(function() {
            expect(scene().dataScale[0]).toBeCloseTo(1, 1);
        })
        .then(done, done.fail);
    });

    it('a colour or opacity edit leaves the pick buffer as it is; a size edit does not', function(done) {
        var n0;
        var first;
        var trail = [];
        function draws() { return scene().glplot.pickStats.draws; }
        Plotly.newPlot(gd, [cloud(3000), cloud(3000, {}, 7)], layout())
        .then(delay(900))
        // warm up: the first plot call after newPlot is followed by one pick pass, also for a colour edit
        .then(function() { return Plotly.restyle(gd, 'marker.color', 'orange', [1]); })
        .then(delay(500))
        .then(function() {
            gd.on('plotly_hover', function(e) { trail.push(e.points[0].curveNumber + ':' + e.points[0].pointNumber); });
            mouseEvent('mousemove', 300, 200);
        })
        .then(delay(100))
        .then(function() {
            first = trail[trail.length - 1];
            expect(first).toBeDefined();
            mouseEvent('mousemove', 5, 5);
            n0 = draws();
            return Plotly.restyle(gd, 'marker.color', 'green', [0]);
        })
        .then(function() { return Plotly.restyle(gd, 'marker.opacity', 0.6); })
        .then(delay(500))
        .then(function() {
            trail.length = 0;
            mouseEvent('mousemove', 300, 200);
        })
        .then(delay(100))
        .then(function() {
            expect(draws()).toBe(n0, 'no pick pass after colour and opacity');
            expect(trail[trail.length - 1]).toBe(first);
            mouseEvent('mousemove', 5, 5);
            return Plotly.restyle(gd, 'marker.size', 20);
        })
        .then(delay(500))
        .then(function() {
            expect(draws()).toBe(n0 + 1, 'one pass after the size changed');
        })
        .then(done, done.fail);
    });
});
