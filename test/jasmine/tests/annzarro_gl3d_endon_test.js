var Plotly = require('../../../lib/index');
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

// AnnZarro: the text of a gl3d axis that points at the camera (ANNZARRO_CHANGES.md). The tick labels and titles are oriented from the
// projected direction of an axis; an axis a few px long on screen has none (atan2 of noise), so the scene measures every axis on screen
// (glplot.axes.lastScreenLength) and keeps the text of a short one horizontal / skips its ticks.

describe('gl3d axis text of an axis that points at the camera', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(destroyGraphDiv);

    function draw(eye, ortho) {
        return Plotly.newPlot(gd, [{
            type: 'scatter3d', mode: 'markers',
            x: [0, 1, 2, 3], y: [0, 2, 1, 3], z: [3, 1, 2, 0], marker: {size: 4}
        }], {
            width: 500, height: 400,
            scene: {camera: {eye: eye, projection: {type: ortho ? 'orthographic' : 'perspective'}}, xaxis: {title: {text: 'a long title of x'}}, yaxis: {title: {text: 'a long title of y'}}, zaxis: {title: {text: 'a long title of z'}}}
        });
    }

    function lengths() {
        return gd._fullLayout.scene._scene.glplot.axes.lastScreenLength;
    }

    it('measures all three axes on screen, long when seen from the side', function(done) {
        draw({x: 1.6, y: 1.6, z: 1.2}).then(function() {
            var len = lengths();
            expect(len.length).toBe(3);
            len.forEach(function(v) { expect(v).toBeGreaterThan(24); });
        }).then(done, done.fail);
    });

    it('finds the axis the camera looks along short (orthographic: the edge of the cube is a point)', function(done) {
        draw({x: 0.0, y: 0.0, z: 2.5}, true).then(function() {
            var len = lengths();
            expect(len[2]).toBeLessThan(24);
            expect(len[0]).toBeGreaterThan(24);
            expect(len[1]).toBeGreaterThan(24);
        }).then(done, done.fail);
    });

    it('still draws, without an error, when the camera looks along an axis', function(done) {
        spyOn(console, 'error');
        draw({x: 0.0, y: 0.0, z: 2.5}, true).then(function() {
            expect(gd._fullLayout.scene._scene.glplot).toBeDefined();
            expect(console.error).not.toHaveBeenCalled();
        }).then(done, done.fail);
    });
});
