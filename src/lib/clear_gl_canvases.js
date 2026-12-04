'use strict';

/**
 * Clear gl frame (if any). This is a common pattern as
 * we usually set `preserveDrawingBuffer: true` during
 * gl context creation (e.g. via `reglUtils.prepare`).
 *
 * @param {DOM node or object} gd : graph div object
 */
module.exports = function clearGlCanvases(gd) {
    var fullLayout = gd._fullLayout;

    if(fullLayout._glcanvas && fullLayout._glcanvas.size()) {
        // AnnZarro: a scattergl scene with a level of detail may keep a copy of the full picture
        // on screen (traces/scattergl/lod.js)
        for(var k in fullLayout._plots) {
            var scene = fullLayout._plots[k]._scene;
            if(scene && scene.lod && scene.lod.beforeClear) scene.lod.beforeClear();
        }

        fullLayout._glcanvas.each(function(d) {
            if(d.regl) d.regl.clear({color: true, depth: true});
        });
    }
};
