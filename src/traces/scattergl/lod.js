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
 * The full picture is drawn `layout.lod.slice` points at a time, in the order
 * and with the GL draws of a plain full draw, so its pixels are the same. A
 * copy of the preview covers the canvas until the last part is in. The next
 * part is issued when the GPU has finished the last one (a timer query, asked
 * once per animation frame), so that a draw request in between waits for one
 * part at most; the parts that are left are then dropped.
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
    var frame = null;
    var run = null;
    var cover = null;
    var covered = null;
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

    // the canvas the scene draws on
    function glCanvas() {
        return gd._fullLayout._glcanvas.node();
    }

    // a copy of what is on the canvas is shown in its place, so that it can be drawn on in parts
    function coverCanvas() {
        var c = glCanvas();
        if(!cover) {
            cover = document.createElement('canvas');
            cover.className = 'gl-lod-cover';
            cover.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none';
        }
        if(cover.parentNode !== c.parentNode) c.parentNode.appendChild(cover);
        cover.width = c.width;
        cover.height = c.height;
        cover.style.width = c.style.width;
        cover.style.height = c.style.height;
        cover.style.display = '';
        cover.getContext('2d').drawImage(c, 0, 0);
        c.style.visibility = 'hidden';
        covered = c;
    }

    function uncover() {
        if(!covered) return;
        covered.style.visibility = '';
        covered = null;
        cover.style.display = 'none';
        // let go of the copy's pixels
        cover.width = cover.height = 0;
    }

    function endRun() {
        if(frame !== null) {
            window.cancelAnimationFrame(frame);
            frame = null;
        }
        if(run) {
            if(run.query) run.ext.deleteQueryEXT(run.query);
            run = null;
        }
        uncover();
    }

    function cancel() {
        if(timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        endRun();
    }

    // one part of the full picture; the next when the GPU has finished this one
    function step() {
        var me = run;
        var ext = me.ext;
        frame = null;
        if(me.query) {
            // not available yet: ask again in the next frame (for 2 s at most, should a query never come back)
            if(!ext.getQueryObjectEXT(me.query, ext.QUERY_RESULT_AVAILABLE_EXT) && Date.now() - me.asked < 2000) {
                frame = window.requestAnimationFrame(step);
                return;
            }
            ext.deleteQueryEXT(me.query);
            me.query = null;
        }
        var gl = me.gl;
        if(ext) {
            me.query = ext.createQueryEXT();
            ext.beginQueryEXT(ext.TIME_ELAPSED_EXT, me.query);
        }
        var done = scene.scatter2d.drawRange(me, me.slice, scene.hidden);
        if(ext) {
            ext.endQueryEXT(ext.TIME_ELAPSED_EXT);
            gl.flush();
            me.asked = Date.now();
        } else if(!done) {
            // no timer query: wait here for the GPU, one part long
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        }
        if(done) {
            endRun();
            scene.dirty = false;
            set('full', S.stride, S.total, 'settle');
        } else {
            frame = window.requestAnimationFrame(step);
        }
    }

    function refine() {
        var opts = gd._fullLayout.lod;
        timer = null;
        if(!scene.scatter2d) return;
        if(!(opts.slice > 0)) {
            clearGlCanvases(gd);
            fullDraw.call(scene);
            set('full', S.stride, S.total, 'settle');
            return;
        }
        var gl = scene.scatter2d.gl;
        run = {g: 0, off: 0, slice: opts.slice, gl: gl, ext: gl.getExtension('EXT_disjoint_timer_query'), query: null, asked: 0};
        coverCanvas();
        clearGlCanvases(gd);
        step();
    }

    function contextLost() {
        cancel();
    }
    if(gd.on) gd.on('plotly_webglcontextlost', contextLost);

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

    // the full picture now, in one draw
    S.settle = function() {
        if(S.state !== 'preview') return;
        cancel();
        clearGlCanvases(gd);
        fullDraw.call(scene);
        set('full', S.stride, S.total, 'settle');
    };

    // nothing pending and nothing covered (the scene is destroyed)
    S.cancel = function() {
        cancel();
        if(cover && cover.parentNode) cover.parentNode.removeChild(cover);
        if(gd.removeListener) gd.removeListener('plotly_webglcontextlost', contextLost);
    };
};
