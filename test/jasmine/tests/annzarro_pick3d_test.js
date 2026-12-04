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
