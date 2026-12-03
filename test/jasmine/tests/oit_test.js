var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');
var supplyAllDefaults = require('../assets/supply_defaults');
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');
var delay = require('../assets/delay');
var failTest = require('../assets/fail_test');

describe('order independent transparency attributes', function() {
    function fullScene(sceneIn) {
        var gd = {data: [{type: 'scatter3d', x: [1], y: [1], z: [1]}], layout: {scene: sceneIn}};
        supplyAllDefaults(gd);
        return gd._fullLayout.scene;
    }

    it('scene.oit defaults to auto and rejects unknown values', function() {
        expect(fullScene({}).oit).toBe('auto');
        expect(fullScene({oit: 'off'}).oit).toBe('off');
        ['D8', 'D16', 'D2-8', 'D2-16'].forEach(function(v) {
            expect(fullScene({oit: v}).oit).toBe(v);
        });
        expect(fullScene({oit: 'bogus'}).oit).toBe('auto');
    });

    it('scene.markerrender defaults to auto', function() {
        expect(fullScene({}).markerrender).toBe('auto');
        expect(fullScene({markerrender: 'glyph'}).markerrender).toBe('glyph');
        expect(fullScene({markerrender: 'disc'}).markerrender).toBe('disc');
        expect(fullScene({markerrender: 'bogus'}).markerrender).toBe('auto');
    });

    it('scatter3d alwaysontop defaults to false', function() {
        var gd = {data: [
            {type: 'scatter3d', x: [1], y: [1], z: [1]},
            {type: 'scatter3d', x: [1], y: [1], z: [1], alwaysontop: true}
        ]};
        supplyAllDefaults(gd);
        expect(gd._fullData[0].alwaysontop).toBe(false);
        expect(gd._fullData[1].alwaysontop).toBe(true);
    });
});

describe('order independent transparency rendering', function() {
    var gd;

    beforeEach(function() {
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 30000;
        gd = createGraphDiv();
    });

    afterEach(function() {
        window.__plotlyOITTestHooks = null;
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function plot(eyez, opacity, sceneExtra) {
        var scene = Lib.extendFlat({
            xaxis: {range: [-1, 1], visible: false},
            yaxis: {range: [-1, 1], visible: false},
            zaxis: {range: [-1, 1], visible: false},
            bgcolor: 'white',
            aspectmode: 'cube',
            camera: {
                eye: {x: 0, y: 0, z: eyez},
                up: {x: 0, y: 1, z: 0},
                projection: {type: 'orthographic'}
            }
        }, sceneExtra || {});
        return Plotly.react(gd, [{
            type: 'scatter3d', mode: 'markers',
            x: [0, 0], y: [0, 0], z: [0.5, -0.5],
            marker: {size: 60, opacity: opacity, color: ['red', 'blue'], line: {width: 0}}
        }], {
            width: 400, height: 400, margin: {l: 0, r: 0, t: 0, b: 0},
            paper_bgcolor: 'white', uirevision: Math.random(), scene: scene
        }).then(delay(400));
    }

    function glplot() { return gd._fullLayout.scene._scene.glplot; }
    function status() { return gd._fullLayout.scene._scene.getOITStatus(); }

    function centre() {
        var gl = glplot().gl;
        glplot().redraw();
        var w = gl.drawingBufferWidth;
        var h = gl.drawingBufferHeight;
        var px = new Uint8Array(11 * 11 * 4);
        gl.readPixels((w / 2 | 0) - 5, (h / 2 | 0) - 5, 11, 11, gl.RGBA, gl.UNSIGNED_BYTE, px);
        var m = [0, 0, 0];
        for(var i = 0; i < 121; i++) for(var c = 0; c < 3; c++) m[c] += px[4 * i + c] / 121;
        return m;
    }

    function allPixels() {
        var gl = glplot().gl;
        glplot().redraw();
        var px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }

    function near(got, want, tol) {
        for(var i = 0; i < 3; i++) expect(Math.abs(got[i] - want[i])).not.toBeGreaterThan(tol, 'channel ' + i + ': ' + got + ' vs ' + want);
    }

    it('@gl D16 orders red over blue from either side (a=0.5)', function(done) {
        plot(2.5, 0.5, {oit: 'D16'}).then(function() {
            var st = status();
            expect(st.mode).toBe('D');
            expect(st.nodes).toBe(16);
            near(centre(), [192, 64, 128], 3);
            return plot(-2.5, 0.5, {oit: 'D16'});
        }).then(function() {
            near(centre(), [128, 64, 192], 3);
        }).then(done, done.fail);
    });

    it('@gl scene.oit=off keeps today\'s order dependent pass', function(done) {
        plot(2.5, 0.5, {oit: 'off'}).then(function() {
            var st = status();
            expect(st.mode).toBe('legacy');
            expect(st.reason).toBe('off');
            // blue is drawn last in both views
            near(centre(), [128, 64, 192], 3);
        }).then(done, done.fail);
    });

    it('@gl falls back to today\'s pass without float render targets', function(done) {
        var statusEvents = [];
        var off;
        plot(2.5, 0.5, {oit: 'off'}).then(function() {
            off = allPixels();
            window.__plotlyOITTestHooks = {disableExt: ['WEBGL_color_buffer_float', 'EXT_color_buffer_half_float']};
            gd.on('plotly_oitstatus', function(s) { statusEvents.push(s); });
            glplot().resetOIT();
            glplot().setOIT('D16');
        }).then(delay(200)).then(function() {
            var st = status();
            expect(st.mode).toBe('legacy');
            expect(st.tier).toBe(4);
            expect(st.reason).toBe('no-float-target');
            expect(statusEvents.length).toBeGreaterThan(0);
            expect(statusEvents[statusEvents.length - 1].reason).toBe('no-float-target');
            var px = allPixels();
            var diff = 0;
            for(var i = 0; i < px.length; i++) if(px[i] !== off[i]) diff++;
            expect(diff).toBe(0, 'last tier must equal today\'s pixels');
        }).then(done, done.fail);
    });

    it('@gl markerrender=glyph with oit=off draws glyph meshes through the legacy pass', function(done) {
        plot(2.5, 0.5, {oit: 'off', markerrender: 'glyph'}).then(function() {
            var obj = glplot().objects[0];
            expect(obj.discActive).toBe(false);
            expect(obj.vertexCount).toBeGreaterThan(50);
            expect(status().mode).toBe('legacy');
        }).then(done, done.fail);
    });

    it('@gl markerrender=auto draws circle markers as 1-vertex discs', function(done) {
        plot(2.5, 0.5, {oit: 'D16'}).then(function() {
            var obj = glplot().objects[0];
            expect(obj.discActive).toBe(true);
            expect(obj.vertexCount).toBe(2);
            near(centre(), [192, 64, 128], 3);
        }).then(done, done.fail);
    });
});
