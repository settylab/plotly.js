'use strict';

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
 * An edit of a plot that is fully drawn does not preview (unless
 * `layout.lod.edits` is 'preview'): when the canvas is about to be cleared
 * (lib/clear_gl_canvases) a copy of the full picture is taken, and if the draw
 * that follows has the same ranges, plot area and size, that copy stays on
 * screen while the new full picture is drawn, at once and in one draw; state
 * 'stale' until the GPU has finished it.
 *
 * scene.lod = {state, stride, shown, total, settle()}
 *   state: 'off' (every draw is a full draw), 'preview', 'stale' or 'full'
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
    var held = null;
    var heldTimer = null;
    var view = '';

    // the stride for n points: the smallest power of two, at least 2, that brings them within the budget
    function strideFor(n, opts) {
        if(n < opts.minpoints) return 0;
        var k = 2;
        while(k < opts.maxstride && n / k > opts.budget) k *= 2;
        return k;
    }

    // The alpha a point of each trace is drawn with (colour alpha times opacity), for a preview of every k-th point to
    // draw it as 1 - (1 - a) ** k (regl-scatter2d drawStride). Read from the first point's colour: a trace whose points
    // have different alphas, or an opacity per point, is compensated by the first one, or not at all (no entry).
    function alphasOf() {
        var out = [];
        for(var i = 0; i < scene.count; i++) {
            var m = scene.markerOptions[i];
            if(!m || typeof m.opacity !== 'number') continue;
            var c = m.colors && m.colors[0] || m.color;
            var a = c && c.length > 3 ? c[3] : 1;
            if(m.colors) {
                // converted colours are 0 to 1, a single colour is uint8
                if(a > 1) a /= 255;
            } else if(c && c.length > 3) {
                a /= 255;
            }
            if(a > 0) out[i] = m.opacity * a;
        }
        return out;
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

    function clearCanvases() {
        gd._fullLayout._glcanvas.each(function(d) {
            if(d.regl) d.regl.clear({color: true, depth: true});
        });
    }

    // what decides where the points are on the canvas
    function viewOf() {
        var fullLayout = gd._fullLayout;
        var xa = subplot.xaxis;
        var ya = subplot.yaxis;
        return [xa.range[0], xa.range[1], ya.range[0], ya.range[1], xa._offset, xa._length, ya._offset, ya._length,
            fullLayout.width, fullLayout.height].join();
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

    // nothing pending; what covers the canvas stays
    function stop() {
        if(timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        if(heldTimer !== null) {
            clearTimeout(heldTimer);
            heldTimer = null;
        }
        held = null;
        if(frame !== null) {
            window.cancelAnimationFrame(frame);
            frame = null;
        }
        if(run) {
            if(run.query) run.ext.deleteQueryEXT(run.query);
            run = null;
        }
    }

    function endRun() {
        stop();
        uncover();
    }

    var cancel = endRun;

    // whether the GPU has finished what the run's query spans (asked for `ms` at most, should a query never come back)
    function pending(me, ms) {
        if(!me.query) return false;
        if(!me.ext.getQueryObjectEXT(me.query, me.ext.QUERY_RESULT_AVAILABLE_EXT) && Date.now() - me.asked < ms) return true;
        me.ext.deleteQueryEXT(me.query);
        me.query = null;
        return false;
    }

    // one part of the full picture; the next when the GPU has finished this one
    function step() {
        var me = run;
        var ext = me.ext;
        frame = null;
        if(pending(me, 2000)) {
            frame = window.requestAnimationFrame(step);
            return;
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
            clearCanvases();
            fullDraw.call(scene);
            set('full', S.stride, S.total, 'settle');
            return;
        }
        var gl = scene.scatter2d.gl;
        run = {g: 0, off: 0, slice: opts.slice, gl: gl, ext: gl.getExtension('EXT_disjoint_timer_query'), query: null, asked: 0};
        coverCanvas();
        clearCanvases();
        step();
    }

    // The canvas is about to be cleared (lib/clear_gl_canvases). When it holds the full picture, a copy of it
    // is shown in its place; scene.draw then decides whether the copy stays (an edit) or goes (another view).
    S.beforeClear = function() {
        var opts = gd._fullLayout.lod;
        if(ranged || !opts || opts.edits === 'preview' || !glCanvas()) return;
        if(S.state === 'full' && !covered) coverCanvas();
        else if(S.state !== 'stale' || !covered) return;
        held = view;
        // no draw follows the clear: the copy goes
        if(heldTimer === null) {
            heldTimer = setTimeout(function() {
                heldTimer = null;
                if(held !== null) {
                    held = null;
                    if(!run) uncover();
                }
            }, 0);
        }
    };

    // an edit of a fully drawn plot: the new full picture in one draw, under the copy of the old one
    function holdDraw(k, n, reason) {
        var gl = scene.scatter2d.gl;
        var ext = gl.getExtension('EXT_disjoint_timer_query');
        var me = run = {ext: ext, query: null, asked: 0};
        if(ext) {
            me.query = ext.createQueryEXT();
            ext.beginQueryEXT(ext.TIME_ELAPSED_EXT, me.query);
        }
        fullDraw.call(scene);
        if(ext) {
            ext.endQueryEXT(ext.TIME_ELAPSED_EXT);
            gl.flush();
            me.asked = Date.now();
        } else {
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        }
        set('stale', k, n, reason);
        (function wait() {
            frame = null;
            if(pending(me, 5000)) {
                frame = window.requestAnimationFrame(wait);
                return;
            }
            endRun();
            set('full', k, n, 'settle');
        })();
    }

    // only a loss of a canvas of this plot: the browser reports the loss of a released canvas a task
    // later, on the same graph div, when a new plot may already be in it
    function contextLost(d) {
        var target = d && d.event && d.event.target;
        var own = false;
        var glcanvas = gd._fullLayout && gd._fullLayout._glcanvas;
        if(target && glcanvas) {
            glcanvas.each(function() { if(this === target) own = true; });
        }
        if(own) cancel();
    }
    if(gd.on) gd.on('plotly_webglcontextlost', contextLost);

    scene.update = function(opt) {
        if(opt && opt.range) ranged = true;
        return update.apply(scene, arguments);
    };

    scene.draw = function() {
        var opts = gd._fullLayout.lod;
        var reason = ranged ? 'range' : 'plot';
        var was = held;
        var now = viewOf();
        ranged = false;
        stop();
        var n = points(opts);
        var k = n ? strideFor(n, opts) : 0;
        if(k && was !== null && was === now && reason === 'plot') {
            view = now;
            holdDraw(k, n, reason);
            return;
        }
        uncover();
        view = now;
        if(!k) {
            fullDraw.call(scene);
            set('off', 0, n, reason);
            return;
        }
        scene.scatter2d.drawStride(k, scene.hidden, alphasOf());
        scene.dirty = false;
        set('preview', k, n, reason);
        timer = setTimeout(refine, opts.settle);
    };

    // the full picture now, in one draw
    S.settle = function() {
        if(S.state !== 'preview' && S.state !== 'stale') return;
        cancel();
        clearCanvases();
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
