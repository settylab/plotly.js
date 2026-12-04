'use strict';

var clearGlCanvases = require('../../lib/clear_gl_canvases');

/*
 * AnnZarro: level of detail at draw time (ANNZARRO_CHANGES.md).
 *
 * With `layout.lod.minpoints` set and that many visible points in the scene,
 * `scene.draw` draws a preview (every k-th point of every trace) and the full
 * picture follows `layout.lod.settle` ms after the last draw request. Any draw
 * request in between previews again and restarts the wait.
 *
 * scene.lod = {state, stride, shown, total, settle()}
 *   state: 'off' (every draw is a full draw), 'preview' or 'full'
 *   total: the visible points N; stride: k (0 when off);
 *   shown: the points on screen, about N / k in a preview
 *   settle(): draw the full picture now
 * The graph emits `plotly_lod` with {subplot, state, stride, shown, total, reason}
 * when these change; reason is 'plot', 'range' (a drag or wheel) or 'settle'.
 */
module.exports = function attachLod(gd, subplot, scene) {
    var fullDraw = scene.draw;
    var update = scene.update;
    var S = scene.lod = {state: 'off', stride: 0, shown: 0, total: 0};
    var timer = null;
    var ranged = false;

    // the stride for n points: the smallest power of two, at least 2, that brings them within the budget
    function strideFor(n, opts) {
        if(n < opts.minpoints) return 0;
        var k = 2;
        while(k < opts.maxstride && n / k > opts.budget) k *= 2;
        return k;
    }

    // the visible points of the scene when it can be drawn in a preview, else 0
    function points(opts) {
        var fullLayout = gd._fullLayout;
        var sc = scene.scatter2d;
        if(!opts || !(opts.minpoints > 0) || gd._context.staticPlot || !sc || !sc.lodCount) return 0;
        // markers only, none selected. The regl components outlive the traces that needed them, so the
        // options of this calc say what is drawn
        for(var i = 0; i < scene.count; i++) {
            if(scene.lineOptions[i] || scene.fillOptions[i] || scene.errorXOptions[i] || scene.errorYOptions[i] ||
                scene.textOptions[i] || scene.selectBatch[i].length || scene.unselectBatch[i].length) return 0;
        }
        // the canvas is shared: the full picture is drawn again on a cleared canvas, so this scene must be the only one
        if(fullLayout._has('splom') || fullLayout._has('polar')) return 0;
        for(var k in fullLayout._plots) {
            var other = fullLayout._plots[k]._scene;
            if(other && other !== scene) return 0;
        }
        var n = sc.lodCount(scene.hidden, scene.visibleCount);
        return n > 0 ? n : 0;
    }

    function set(state, k, n, reason) {
        var shown = state === 'preview' ? Math.round(n / k) : n;
        if(S.state === state && S.stride === k && S.total === n) return;
        S.state = state;
        S.stride = k;
        S.total = n;
        S.shown = shown;
        if(gd.emit) {
            gd.emit('plotly_lod', {subplot: subplot.id, state: state, stride: k, shown: shown, total: n, reason: reason});
        }
    }

    function cancel() {
        if(timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    }

    function refine() {
        timer = null;
        if(!scene.scatter2d) return;
        clearGlCanvases(gd);
        fullDraw.call(scene);
        set('full', S.stride, S.total, 'settle');
    }

    scene.update = function(opt) {
        if(opt && opt.range) ranged = true;
        return update.apply(scene, arguments);
    };

    scene.draw = function() {
        var opts = gd._fullLayout.lod;
        var reason = ranged ? 'range' : 'plot';
        ranged = false;
        cancel();
        var n = points(opts);
        var k = n ? strideFor(n, opts) : 0;
        if(!k) {
            fullDraw.call(scene);
            set('off', 0, n, reason);
            return;
        }
        scene.scatter2d.drawStride(k, scene.hidden);
        scene.dirty = false;
        set('preview', k, n, reason);
        timer = setTimeout(refine, opts.settle);
    };

    S.settle = function() {
        if(S.state !== 'preview') return;
        cancel();
        refine();
    };

    S.cancel = cancel;
};
