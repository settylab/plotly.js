/** The `layout.lod` container after defaults. */
interface LodOptions {
    minpoints: number;
    budget: number;
    maxstride: number;
    settle: number;
    slice: number;
    edits: 'hold' | 'preview';
}

type LodState = 'off' | 'preview' | 'stale' | 'full';
type LodReason = 'plot' | 'range' | 'settle';

/** The work that waits for the GPU: the parts of a full picture, or the one draw of a held edit. */
interface LodRun {
    /** Index of the next group for `drawRange`. */
    g: number;
    /** Offset of the next point in that group. */
    off: number;
    slice: number;
    gl: WebGLRenderingContext;
    /** `EXT_disjoint_timer_query`, or null. */
    ext: any;
    query: unknown;
    /** Time of the last query, from `Date.now()`. */
    asked: number;
}

const TIMER_QUERY = 'EXT_disjoint_timer_query';
// A timer query that never returns must not stop the plot.
const PART_TIMEOUT = 2000;
const HOLD_TIMEOUT = 5000;

/**
 * Attach the level of detail to the scene of a scattergl subplot.
 *
 * With `layout.lod.minpoints` set, `scene.draw` draws a preview of every k-th point.
 * The full picture follows `layout.lod.settle` ms after the last draw request, in parts.
 * The function replaces `scene.draw` and `scene.update` and adds `scene.lod`:
 * `{state, stride, shown, total, settle(), beforeClear(), cancel()}`.
 * The graph emits `plotly_lod` when `state`, `stride` or `total` changes.
 * Without `layout.lod`, `scene.draw` draws as before.
 *
 * @param gd - the graph div
 * @param subplot - the cartesian subplot (`plotinfo`) that owns the scene
 * @param scene - the scattergl scene of the subplot
 */
export function attachLod(gd: any, subplot: any, scene: any) {
    const fullDraw = scene.draw;
    const update = scene.update;
    const S = (scene.lod = { state: 'off' as LodState, stride: 0, shown: 0, total: 0 } as any);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let frame: number | null = null;
    let run: LodRun | null = null;
    let cover: HTMLCanvasElement | null = null;
    let covered: HTMLCanvasElement | null = null;
    // A drag or a wheel changed the range since the last draw.
    let ranged = false;
    // The view of the full picture that the cover shows, between a clear and the next draw.
    let held: string | null = null;
    let heldTimer: ReturnType<typeof setTimeout> | null = null;
    let view = '';

    const strideFor = (n: number, opts: LodOptions) => {
        if (n < opts.minpoints) return 0;
        let k = 2;
        while (k < opts.maxstride && n / k > opts.budget) k *= 2;
        return k;
    };

    /** The visible points of the scene, or 0 if the scene cannot show a preview. */
    const points = (opts: LodOptions | undefined) => {
        const fullLayout = gd._fullLayout;
        const scatter = scene.scatter2d;
        if (!opts || !(opts.minpoints > 0) || gd._context.staticPlot || !scatter || !scatter.lodCount) return 0;
        // The regl components stay after their traces go, so the options of this calc tell what the scene draws.
        for (let i = 0; i < scene.count; i++) {
            if (
                scene.lineOptions[i] ||
                scene.fillOptions[i] ||
                scene.errorXOptions[i] ||
                scene.errorYOptions[i] ||
                scene.textOptions[i] ||
                scene.selectBatch[i].length ||
                scene.unselectBatch[i].length
            )
                return 0;
        }
        // All regl scenes share one canvas, and the full picture needs a clear of that canvas.
        if (fullLayout._has('splom') || fullLayout._has('polar')) return 0;
        for (const id in fullLayout._plots) {
            const other = fullLayout._plots[id]._scene;
            if (other && other !== scene) return 0;
        }
        const n = scatter.lodCount(scene.hidden, scene.visibleCount);
        return n > 0 ? n : 0;
    };

    const clearCanvases = () => {
        gd._fullLayout._glcanvas.each((d: any) => {
            if (d.regl) d.regl.clear({ color: true, depth: true });
        });
    };

    /** The ranges and the geometry that fix the position of each point on the canvas. */
    const viewOf = () => {
        const { width, height } = gd._fullLayout;
        const xa = subplot.xaxis;
        const ya = subplot.yaxis;
        return [...xa.range, ...ya.range, xa._offset, xa._length, ya._offset, ya._length, width, height].join();
    };

    const set = (state: LodState, stride: number, total: number, reason: LodReason) => {
        if (S.state === state && S.stride === stride && S.total === total) return;
        const shown = state === 'preview' ? Math.round(total / stride) : total;
        S.state = state;
        S.stride = stride;
        S.total = total;
        S.shown = shown;
        if (gd.emit) gd.emit('plotly_lod', { subplot: subplot.id, state, stride, shown, total, reason });
    };

    const glCanvas = (): HTMLCanvasElement => gd._fullLayout._glcanvas.node();

    /** Show a copy of the canvas in place of the canvas, so that the scene can draw on the canvas in parts. */
    const coverCanvas = () => {
        const canvas = glCanvas();
        if (!cover) {
            cover = document.createElement('canvas');
            cover.className = 'gl-lod-cover';
            cover.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none';
        }
        if (cover.parentNode !== canvas.parentNode) canvas.parentNode!.appendChild(cover);
        cover.width = canvas.width;
        cover.height = canvas.height;
        cover.style.width = canvas.style.width;
        cover.style.height = canvas.style.height;
        cover.style.display = '';
        cover.getContext('2d')!.drawImage(canvas, 0, 0);
        canvas.style.visibility = 'hidden';
        covered = canvas;
    };

    const uncover = () => {
        if (!covered || !cover) return;
        covered.style.visibility = '';
        covered = null;
        cover.style.display = 'none';
        // Release the pixels of the copy.
        cover.width = cover.height = 0;
    };

    /** Stop all work that waits. The cover stays. */
    const stop = () => {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        if (heldTimer !== null) {
            clearTimeout(heldTimer);
            heldTimer = null;
        }
        held = null;
        if (frame !== null) {
            window.cancelAnimationFrame(frame);
            frame = null;
        }
        if (run) {
            if (run.query) run.ext.deleteQueryEXT(run.query);
            run = null;
        }
    };

    const cancel = () => {
        stop();
        uncover();
    };

    /** Tell if the GPU still works on the draws of the last query of `me`, for `ms` at most. */
    const pending = (me: LodRun, ms: number) => {
        if (!me.query) return false;
        const available = me.ext.getQueryObjectEXT(me.query, me.ext.QUERY_RESULT_AVAILABLE_EXT);
        if (!available && Date.now() - me.asked < ms) return true;
        me.ext.deleteQueryEXT(me.query);
        me.query = null;
        return false;
    };

    /** Do `draw` and start a timer query on `me` for the draw. Without the extension, wait for the GPU. */
    const timed = (me: LodRun, draw: () => boolean, wait: (done: boolean) => boolean) => {
        const { gl, ext } = me;
        if (ext) {
            me.query = ext.createQueryEXT();
            ext.beginQueryEXT(ext.TIME_ELAPSED_EXT, me.query);
        }
        const done = draw();
        if (ext) {
            ext.endQueryEXT(ext.TIME_ELAPSED_EXT);
            gl.flush();
            me.asked = Date.now();
        } else if (wait(done)) {
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        }
        return done;
    };

    const newRun = (slice: number): LodRun => {
        const gl = scene.scatter2d.gl;
        // A context wrapper can return an object without functions for an extension that the wrapper does not
        // know, as virtual-webgl does. Such an extension counts as missing.
        let ext = gl.getExtension(TIMER_QUERY);
        if (!ext || typeof ext.createQueryEXT !== 'function' || typeof ext.getQueryObjectEXT !== 'function') ext = null;
        return { g: 0, off: 0, slice, gl, ext, query: null, asked: 0 };
    };

    /** Draw one part of the full picture. Draw the next part when the GPU finished this part. */
    const step = () => {
        const me = run!;
        frame = null;
        if (pending(me, PART_TIMEOUT)) {
            frame = window.requestAnimationFrame(step);
            return;
        }
        const done = timed(
            me,
            () => scene.scatter2d.drawRange(me, me.slice, scene.hidden),
            (last) => !last
        );
        if (done) {
            cancel();
            scene.dirty = false;
            set('full', S.stride, S.total, 'settle');
        } else {
            frame = window.requestAnimationFrame(step);
        }
    };

    const refine = () => {
        const opts: LodOptions = gd._fullLayout.lod;
        timer = null;
        if (!scene.scatter2d) return;
        if (!(opts.slice > 0)) {
            clearCanvases();
            fullDraw.call(scene);
            set('full', S.stride, S.total, 'settle');
            return;
        }
        run = newRun(opts.slice);
        coverCanvas();
        clearCanvases();
        step();
    };

    /**
     * Draw the new full picture of an edit in one draw, below the copy of the old full picture.
     * A settle time or parts only delay the new picture, because the old picture stays on screen.
     */
    const holdDraw = (stride: number, total: number, reason: LodReason) => {
        const me = (run = newRun(0));
        timed(
            me,
            () => {
                fullDraw.call(scene);
                return true;
            },
            () => true
        );
        set('stale', stride, total, reason);
        const wait = () => {
            frame = null;
            if (pending(me, HOLD_TIMEOUT)) {
                frame = window.requestAnimationFrame(wait);
                return;
            }
            cancel();
            set('full', stride, total, 'settle');
        };
        wait();
    };

    // The browser reports the loss of a released canvas one task later, on the same graph div.
    // A new plot can then own the graph div, so only a canvas of this plot counts.
    const contextLost = (d: any) => {
        const target = d?.event?.target;
        const glcanvas = gd._fullLayout?._glcanvas;
        if (!target || !glcanvas) return;
        let own = false;
        glcanvas.each(function (this: Element) {
            if (this === target) own = true;
        });
        if (own) cancel();
    };
    if (gd.on) gd.on('plotly_webglcontextlost', contextLost);

    scene.update = function (opt: any) {
        if (opt && opt.range) ranged = true;
        return update.apply(scene, arguments);
    };

    scene.draw = () => {
        const opts: LodOptions | undefined = gd._fullLayout.lod;
        const reason: LodReason = ranged ? 'range' : 'plot';
        const was = held;
        const now = viewOf();
        ranged = false;
        stop();
        const total = points(opts);
        const stride = total ? strideFor(total, opts!) : 0;
        view = now;
        if (stride && was === now && reason === 'plot') {
            holdDraw(stride, total, reason);
            return;
        }
        uncover();
        if (!stride) {
            fullDraw.call(scene);
            set('off', 0, total, reason);
            return;
        }
        scene.scatter2d.drawStride(stride, scene.hidden);
        scene.dirty = false;
        set('preview', stride, total, reason);
        timer = setTimeout(refine, opts!.settle);
    };

    /**
     * Prepare for a clear of the canvas. `clearGlCanvases` calls this function.
     * If the canvas shows the full picture, a copy takes the place of the canvas.
     * The next `scene.draw` keeps the copy for an edit and removes the copy for a new view.
     */
    S.beforeClear = () => {
        const opts: LodOptions | undefined = gd._fullLayout.lod;
        if (ranged || !opts || opts.edits === 'preview' || !glCanvas()) return;
        if (S.state === 'full' && !covered) coverCanvas();
        else if (S.state !== 'stale' || !covered) return;
        held = view;
        if (heldTimer !== null) return;
        // If no draw follows the clear, remove the copy.
        heldTimer = setTimeout(() => {
            heldTimer = null;
            if (held === null) return;
            held = null;
            if (!run) uncover();
        }, 0);
    };

    /** Draw the full picture now, in one draw. */
    S.settle = () => {
        if (S.state !== 'preview' && S.state !== 'stale') return;
        cancel();
        clearCanvases();
        fullDraw.call(scene);
        set('full', S.stride, S.total, 'settle');
    };

    /** Stop all work and remove the cover. `scene.destroy` calls this function. */
    S.cancel = () => {
        cancel();
        if (cover && cover.parentNode) cover.parentNode.removeChild(cover);
        if (gd.removeListener) gd.removeListener('plotly_webglcontextlost', contextLost);
    };
}
