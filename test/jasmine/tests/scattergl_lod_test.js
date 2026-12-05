const Plotly = require('../../../lib/index');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

// level of detail at draw time: layout.lod, scene.lod, scene.hidden

function f32(n, seed) {
    const a = new Float32Array(n);
    let s = seed;
    for (let i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

function trace(n, seed, extra) {
    const t = { type: 'scattergl', mode: 'markers', x: f32(n, seed), y: f32(n, seed + 1), marker: { size: 6 } };
    for (let k in extra) t[k] = extra[k];
    return t;
}

// what the regl context of the graph is asked to draw
function watch(gd) {
    let gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
    let log = { elements: [], arrays: [], indexUploads: 0 };
    const de = gl.drawElements;
    const da = gl.drawArrays;
    let bd = gl.bufferData;
    gl.drawElements = function (mode, count, type) {
        log.elements.push([mode, count, type]);
        return de.apply(gl, arguments);
    };
    gl.drawArrays = function (mode, first, count) {
        log.arrays.push([mode, first, count]);
        return da.apply(gl, arguments);
    };
    gl.bufferData = function (target) {
        if (target === gl.ELEMENT_ARRAY_BUFFER) log.indexUploads++;
        return bd.apply(gl, arguments);
    };
    log.gl = gl;
    log.reset = () => {
        log.elements = [];
        log.arrays = [];
        log.indexUploads = 0;
    };
    log.restore = () => {
        gl.drawElements = de;
        gl.drawArrays = da;
        gl.bufferData = bd;
    };
    return log;
}

describe('regl-scatter2d level of detail draws', () => {
    let gd;

    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function scatter() {
        return gd._fullLayout._plots.xy._scene.scatter2d;
    }

    it('@gl counts the points of the groups, with groups left out and counts replaced', (done) => {
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
            .then(() => {
                let sc = scatter();
                expect(sc.lodCount()).toBe(1751);
                expect(sc.lodCount([false, true])).toBe(1250);
                expect(sc.lodCount(null, [100])).toBe(851);
                expect(sc.lodCount([true], [100, 1])).toBe(251);
            })
            .then(done, done.fail);
    });

    it('@gl draws every k-th point of every group through one shared index buffer', (done) => {
        let log;
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
            .then(() => {
                let sc = scatter();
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
                expect(
                    log.elements.map((e) => {
                        return e[1];
                    })
                ).toEqual([250, 63]);
                expect(log.indexUploads).toBe(0);

                // another stride: a new index buffer
                log.reset();
                sc.drawStride(8);
                expect(
                    log.elements.map((e) => {
                        return e[1];
                    })
                ).toEqual([125, 63, 32]);
                expect(log.indexUploads).toBe(1);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl draws the full picture in parts, in order, cutting inside a group', (done) => {
        let log;
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
            .then(() => {
                let sc = scatter();
                log = watch(gd);
                let at = { g: 0, off: 0 };
                expect(sc.drawRange(at, 700)).toBe(false);
                expect(at).toEqual({ g: 0, off: 700 });
                expect(sc.drawRange(at, 700)).toBe(false);
                expect(at).toEqual({ g: 1, off: 400 });
                expect(sc.drawRange(at, 700)).toBe(true);
                expect(log.arrays).toEqual([
                    [log.gl.POINTS, 0, 700],
                    [log.gl.POINTS, 700, 300],
                    [log.gl.POINTS, 0, 400],
                    [log.gl.POINTS, 400, 101],
                    [log.gl.POINTS, 0, 250]
                ]);
                expect(log.elements.length).toBe(0);

                // a group left out, and the whole picture in one part
                log.reset();
                expect(sc.drawRange({ g: 0, off: 0 }, Infinity, [false, true])).toBe(true);
                expect(log.arrays).toEqual([
                    [log.gl.POINTS, 0, 1000],
                    [log.gl.POINTS, 0, 250]
                ]);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl draws a group that lies in several GPU segments piece by piece, with the pixels of the plain draws', (done) => {
        const createScatter = require('regl-scatter2d');
        const segment = createScatter.xySegment;
        let gl, sc, plain, strided, log;
        function read() {
            let px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
        }
        function clear() {
            gd._fullLayout._glcanvas.each((d) => {
                if (d.regl) d.regl.clear({ color: true, depth: true });
            });
        }
        function every(n, k) {
            const out = [];
            for (let i = 0; i < n; i += k) out.push(i);
            return out;
        }
        // 1,024 points per segment: 3 pieces and 2 pieces
        createScatter.xySegment = 4096;
        Plotly.newPlot(
            gd,
            [
                trace(3000, 1, { marker: { size: 9, opacity: 0.6, color: 'red' } }),
                trace(1500, 3, { marker: { size: 9, opacity: 0.6, color: 'blue' } })
            ],
            { width: 400, height: 300, xaxis: { range: [0, 1] }, yaxis: { range: [0, 1] } }
        )
            .then(() => {
                sc = scatter();
                gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
                plain = read();

                // in parts of 700 points
                clear();
                log = watch(gd);
                let at = { g: 0, off: 0 };
                while (!sc.drawRange(at, 700));
                expect(
                    log.arrays.map((a) => {
                        return [a[1], a[2]];
                    })
                ).toEqual([
                    [0, 700],
                    [700, 324],
                    [0, 376],
                    [376, 648],
                    [0, 52],
                    [52, 700],
                    [752, 200],
                    [0, 500],
                    [500, 524],
                    [0, 176],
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
                // (plain: the opacity of the every 5th point as it is, to compare with the plain draw)
                sc.drawStride(5, null, true);
                // pieces of 1024, 1024, 952 and 1024, 476 points; the second starts at its point 1 (1025 in the group)
                expect(
                    log.elements.map((e) => {
                        return e[1];
                    })
                ).toEqual([205, 205, 190, 205, 95]);
                expect(log.indexUploads).toBe(1);
                log.restore();
                expect(read()).toEqual(strided);
            })
            .then(
                () => {
                    createScatter.xySegment = segment;
                },
                (e) => {
                    createScatter.xySegment = segment;
                    throw e;
                }
            )
            .then(done, done.fail);
    });

    it('@gl draws a thinned translucent group as dense as the full one, and a thinned opaque group as it is', (done) => {
        let gl, sc;
        function read() {
            let px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
        }
        function clear() {
            gd._fullLayout._glcanvas.each((d) => {
                if (d.regl) d.regl.clear({ color: true, depth: true });
            });
        }
        function every(n, k) {
            const out = [];
            for (let i = 0; i < n; i += k) out.push(i);
            return out;
        }
        const layout = { width: 400, height: 300, xaxis: { range: [0, 1] }, yaxis: { range: [0, 1] } };
        // 16 markers of opacity 0.05 on one place: 4 of them with the opacity of 4 markers each cover the same
        const pile = {
            type: 'scattergl',
            mode: 'markers',
            x: new Float32Array(16).fill(0.5),
            y: new Float32Array(16).fill(0.5),
            marker: { size: 40, color: 'red', opacity: 0.05 }
        };
        Plotly.newPlot(gd, [pile], layout)
            .then(() => {
                sc = scatter();
                gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
                const full = read();
                // the pixel with the most cover
                let at = 3;
                for (let i = 3; i < full.length; i += 4) if (full[i] > full[at]) at = i;
                expect(full[at]).toBeGreaterThan(100);

                clear();
                sc.drawStride(4);
                const dense = read()[at];
                expect(Math.abs(dense - full[at])).toBeLessThan(9);

                clear();
                sc.drawStride(4, null, true);
                expect(read()[at]).toBeLessThan(full[at] / 2);

                return Plotly.react(gd, [trace(1000, 1, { marker: { size: 9, color: 'blue' } })], layout);
            })
            .then(() => {
                sc = scatter();
                clear();
                sc.draw(every(1000, 4));
                const plain = read();
                clear();
                sc.drawStride(4);
                expect(read()).toEqual(plain);
            })
            .then(done, done.fail);
    });

    it('@gl draws the same pixels in parts as the plain draw does', (done) => {
        let gl, full, parts;
        function read() {
            let px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
        }
        function clear() {
            gd._fullLayout._glcanvas.each((d) => {
                if (d.regl) d.regl.clear({ color: true, depth: true });
            });
        }
        Plotly.newPlot(
            gd,
            [
                trace(3000, 1, { marker: { size: 9, opacity: 0.6, color: 'red' } }),
                trace(3000, 3, { marker: { size: 9, opacity: 0.6, color: 'blue' } }),
                trace(3000, 5, { marker: { size: 12, symbol: 'square', color: 'green' } })
            ],
            { width: 400, height: 300 }
        )
            .then(() => {
                const sc = scatter();
                gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
                full = read();
                clear();
                const at = { g: 0, off: 0 };
                let n = 0;
                while (!sc.drawRange(at, 1234)) n++;
                expect(n).toBe(7);
                parts = read();
                let diff = 0;
                let drawn = 0;
                for (let i = 0; i < full.length; i++) {
                    if (full[i] !== parts[i]) diff++;
                    if (full[i]) drawn++;
                }
                expect(drawn).toBeGreaterThan(10000);
                expect(diff).toBe(0);
            })
            .then(done, done.fail);
    });
});

describe('scattergl scene.hidden', () => {
    let gd;

    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function scene() {
        return gd._fullLayout._plots.xy._scene;
    }
    function counts(log) {
        return log.arrays.map((a) => {
            return a[2];
        });
    }

    it('@gl leaves hidden traces out of the draw, in place, until the next calc', (done) => {
        let log;
        let uploads = 0;
        Plotly.newPlot(gd, [trace(1000, 1), trace(501, 3), trace(250, 5)])
            .then(() => {
                log = watch(gd);
                const bd = log.gl.bufferData;
                log.gl.bufferData = function (target) {
                    if (target === log.gl.ARRAY_BUFFER) uploads++;
                    return bd.apply(log.gl, arguments);
                };
                expect(scene().hidden).toEqual([]);
                expect(scene().visibleCount).toEqual([]);

                scene().setHidden({ 1: true });
                expect(counts(log)).toEqual([1000, 250]);
                expect(uploads).toBe(0);
                expect(scene().hidden[1]).toBe(true);
                expect(gd.calcdata.length).toBe(3);

                // a pan draws the same two
                log.reset();
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.5] });
            })
            .then(() => {
                expect(counts(log)).toEqual([1000, 250]);

                log.reset();
                uploads = 0;
                scene().setHidden({ 1: false, 2: true });
                expect(counts(log)).toEqual([1000, 501]);
                expect(uploads).toBe(0);

                // a calc starts again with nothing hidden
                log.reset();
                return Plotly.restyle(gd, 'marker.size', 7);
            })
            .then(() => {
                expect(scene().hidden).toEqual([]);
                expect(counts(log)).toEqual([1000, 501, 250]);
                log.restore();
            })
            .then(done, done.fail);
    });
});

describe('scattergl layout.lod', () => {
    let gd;
    let events;

    beforeEach(() => {
        gd = createGraphDiv();
        events = [];
    });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    const LOD = { minpoints: 1000, budget: 500, maxstride: 64, settle: 30 };
    function data() {
        return [trace(1000, 1), trace(501, 3), trace(250, 5)];
    }
    function layout(lod, extra) {
        const l = { width: 400, height: 300, lod: JSON.parse(JSON.stringify(lod)) };
        for (let k in extra) l[k] = extra[k];
        return l;
    }
    function scene() {
        return gd._fullLayout._plots.xy._scene;
    }
    function listen() {
        gd.on('plotly_lod', (e) => {
            events.push(e);
        });
    }
    function plot(d, l, config) {
        return Plotly.newPlot(gd, d, l, config).then(listen);
    }
    function states() {
        return events.map((e) => {
            return e.state + ':' + e.reason;
        });
    }
    // resolves when the scene reaches `state`
    function when(state) {
        return new Promise((resolve, reject) => {
            const t0 = Date.now();
            (function poll() {
                if (scene().lod.state === state) resolve();
                else if (Date.now() - t0 > 3000) reject(new Error('never ' + state + ', still ' + scene().lod.state));
                else setTimeout(poll, 5);
            })();
        });
    }
    function clear() {
        gd._fullLayout._glcanvas.each((d) => {
            if (d.regl) d.regl.clear({ color: true, depth: true });
        });
    }
    function pixels() {
        let gl = gd._fullLayout._glcanvas.data()[0].regl._gl;
        const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }
    function differ(a, b) {
        let n = 0;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
        return n;
    }

    it('@gl is off without layout.lod: the draws of before, no event, no layout key', (done) => {
        let log;
        Plotly.newPlot(gd, data(), { width: 400, height: 300 })
            .then(() => {
                listen();
                expect(gd._fullLayout.lod).toBeUndefined();
                expect(scene().lod.state).toBe('off');
                log = watch(gd);
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.5] });
            })
            .then(() => {
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([1000, 501, 250]);
                expect(log.elements.length).toBe(0);
                expect(events.length).toBe(0);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl previews every k-th point, then draws the full picture, and says so', (done) => {
        let log, full;
        plot(data(), layout(LOD))
            .then(() => {
                // 1751 points, budget 500: every 4th
                expect(gd._fullLayout.lod).toEqual({
                    minpoints: 1000,
                    budget: 500,
                    maxstride: 64,
                    settle: 30,
                    slice: 5000000,
                    edits: 'hold'
                });
                expect(scene().lod.state).toBe('preview');
                expect(scene().lod.stride).toBe(4);
                expect(scene().lod.total).toBe(1751);
                expect(scene().lod.shown).toBe(438);
                log = watch(gd);
                return when('full');
            })
            .then(() => {
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([1000, 501, 250]);
                expect(states()).toEqual(['full:settle']);
                expect(events[0]).toEqual({
                    subplot: 'xy',
                    state: 'full',
                    stride: 4,
                    shown: 1751,
                    total: 1751,
                    reason: 'settle'
                });
                full = pixels();

                // an edit: a preview through the index buffer, then the same full picture
                log.reset();
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.5] });
            })
            .then(() => {
                expect(
                    log.elements.map((e) => {
                        return e[1];
                    })
                ).toEqual([250, 126, 63]);
                expect(log.arrays.length).toBe(0);
                expect(events[1]).toEqual({
                    subplot: 'xy',
                    state: 'preview',
                    stride: 4,
                    shown: 438,
                    total: 1751,
                    reason: 'plot'
                });
                return when('full');
            })
            .then(() => {
                expect(states()).toEqual(['full:settle', 'preview:plot', 'full:settle']);
                log.restore();
                full = pixels();
                // the picture without the level of detail
                return Plotly.relayout(gd, { 'lod.minpoints': 0 });
            })
            .then(() => {
                expect(scene().lod.state).toBe('full');
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.5] });
            })
            .then(() => {
                expect(scene().lod.state).toBe('off');
                expect(differ(full, pixels())).toBe(0);
            })
            .then(done, done.fail);
    });

    it('@gl restarts the wait with each draw request and settles once; a drag gives reason range', (done) => {
        function drag(i) {
            scene().update({ range: [0.01 * i, 0.01 * i, 0.5, 0.5] });
            clear();
            scene().draw();
        }
        plot(data(), layout(LOD))
            .then(() => {
                return when('full');
            })
            .then(() => {
                events.length = 0;
                drag(1);
                drag(2);
                return new Promise((r) => {
                    setTimeout(r, 15);
                });
            })
            .then(() => {
                drag(3);
                expect(scene().lod.state).toBe('preview');
                return when('full');
            })
            .then(() => {
                expect(states()).toEqual(['preview:range', 'full:settle']);
            })
            .then(done, done.fail);
    });

    it('@gl draws in full at once on settle()', (done) => {
        let log;
        plot(data(), layout({ minpoints: 1000, budget: 500, settle: 100000 }))
            .then(() => {
                expect(scene().lod.state).toBe('preview');
                log = watch(gd);
                scene().lod.settle();
                expect(scene().lod.state).toBe('full');
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([1000, 501, 250]);
                expect(states()).toEqual(['full:settle']);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl counts visible points only: hidden traces and visibleCount', (done) => {
        plot(data(), layout({ minpoints: 800, budget: 500, settle: 100000 }))
            .then(() => {
                expect(scene().lod.total).toBe(1751);
                scene().visibleCount[0] = 100;
                clear();
                scene().draw();
                // 851 visible points: every 2nd
                expect(scene().lod.total).toBe(851);
                expect(scene().lod.stride).toBe(2);
                expect(events[events.length - 1]).toEqual({
                    subplot: 'xy',
                    state: 'preview',
                    stride: 2,
                    shown: 426,
                    total: 851,
                    reason: 'plot'
                });
                scene().setHidden({ 1: true });
                // 350 visible points: under minpoints, every point is drawn
                expect(scene().lod.total).toBe(350);
                expect(scene().lod.state).toBe('off');
            })
            .then(done, done.fail);
    });

    it('@gl stays off below minpoints, in a static plot, with lines, a selection or a second subplot', (done) => {
        plot(data(), layout({ minpoints: 5000, budget: 500 }))
            .then(() => {
                expect(scene().lod.state).toBe('off');
                let d = data();
                d[1].mode = 'lines+markers';
                return plot(d, layout(LOD));
            })
            .then(() => {
                expect(scene().lod.state).toBe('off');
                let d = data();
                d[0].selectedpoints = [1, 2, 3];
                return plot(d, layout(LOD));
            })
            .then(() => {
                expect(scene().lod.state).toBe('off');
                const d = data();
                d[2].xaxis = 'x2';
                d[2].yaxis = 'y2';
                return plot(d, layout(LOD, { grid: { rows: 1, columns: 2, pattern: 'independent' } }));
            })
            .then(() => {
                expect(scene().lod.state).toBe('off');
                expect(gd._fullLayout._plots.x2y2._scene.lod.state).toBe('off');
                expect(events.length).toBe(0);
                // a big single trace is drawn in a preview like any other
                return plot([trace(120000, 7)], layout({ minpoints: 1000, budget: 50000, settle: 100000 }));
            })
            .then(() => {
                expect(scene().lod.state).toBe('preview');
                expect(scene().lod.stride).toBe(4);
                return plot(data(), layout(LOD), { staticPlot: true });
            })
            .then(() => {
                expect(scene().lod.state).toBe('off');
            })
            .then(done, done.fail);
    });

    it('@gl leaves nothing pending after a purge during a preview', (done) => {
        plot(data(), layout(LOD))
            .then(() => {
                expect(scene().lod.state).toBe('preview');
                Plotly.purge(gd);
                return new Promise((r) => {
                    setTimeout(r, 80);
                });
            })
            .then(() => {
                expect(events.length).toBe(0);
            })
            .then(done, done.fail);
    });

    it('@gl ignores the late context loss of a released canvas, and settles the new plot', (done) => {
        let old;
        plot(data(), layout(LOD))
            .then(() => {
                old = gd.querySelector('.gl-canvas-context');
                Plotly.purge(gd);
                return plot(data(), layout(LOD));
            })
            .then(() => {
                expect(gd.querySelector('.gl-canvas-context')).not.toBe(old);
                expect(scene().lod.state).toBe('preview');
                // the browser reports the loss of the old context a task later, through Plotly's listener on that canvas
                old.dispatchEvent(new Event('webglcontextlost'));
                return when('full');
            })
            .then(() => {
                expect(states()).toEqual(['full:settle']);
            })
            .then(done, done.fail);
    });

    // the full picture in parts
    const PARTS = { minpoints: 1000, budget: 500, maxstride: 64, settle: 40, slice: 400 };
    function glOf() {
        return gd._fullLayout._glcanvas.data()[0].regl._gl;
    }
    function canvas() {
        return gd.querySelector('.gl-canvas-context');
    }
    function cover() {
        return gd.querySelector('.gl-lod-cover');
    }
    function wait(ms) {
        return new Promise((r) => {
            setTimeout(r, ms);
        });
    }
    // a timer query whose result comes when the spec says so (null: the extension is missing)
    function fakeTimer(missing) {
        let gl = glOf();
        const orig = gl.getExtension;
        const f = {
            available: false,
            begun: 0,
            deleted: 0,
            QUERY_RESULT_AVAILABLE_EXT: 1,
            TIME_ELAPSED_EXT: 2,
            createQueryEXT: () => {
                return {};
            },
            deleteQueryEXT: () => {
                f.deleted++;
            },
            beginQueryEXT: () => {
                f.begun++;
            },
            endQueryEXT: () => {},
            getQueryObjectEXT: () => {
                return f.available;
            }
        };
        // 'hollow': an object with the constants and no functions, as virtual-webgl gives for this extension
        const hollow = { QUERY_RESULT_AVAILABLE_EXT: 1, TIME_ELAPSED_EXT: 2, createQueryEXT: undefined };
        gl.getExtension = (name) => {
            if (name !== 'EXT_disjoint_timer_query') return orig.call(gl, name);
            return missing === 'hollow' ? hollow : missing ? null : f;
        };
        f.restore = () => {
            gl.getExtension = orig;
        };
        return f;
    }

    it('@gl draws the full picture in parts under a copy of the preview, each part when the GPU has finished the last', (done) => {
        let log, timer, full;
        plot(data(), layout(PARTS))
            .then(() => {
                timer = fakeTimer();
                log = watch(gd);
                return wait(200);
            })
            .then(() => {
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
            .then(() => {
                expect(log.arrays).toEqual([
                    [log.gl.POINTS, 0, 400],
                    [log.gl.POINTS, 400, 400],
                    [log.gl.POINTS, 800, 200],
                    [log.gl.POINTS, 0, 200],
                    [log.gl.POINTS, 200, 301],
                    [log.gl.POINTS, 0, 99],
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
                return Plotly.relayout(gd, { 'lod.minpoints': 0 });
            })
            .then(() => {
                clear();
                scene().draw();
                expect(scene().lod.state).toBe('off');
                expect(differ(full, pixels())).toBe(0);
            })
            .then(done, done.fail);
    });

    it('@gl waits for the GPU with readPixels when there is no timer query', (done) => {
        let gl, rp;
        let reads = 0;
        plot(data(), layout(PARTS))
            .then(() => {
                fakeTimer(true);
                gl = glOf();
                rp = gl.readPixels;
                gl.readPixels = function (x, y, w, h) {
                    if (w === 1 && h === 1) reads++;
                    return rp.apply(gl, arguments);
                };
                return when('full');
            })
            .then(() => {
                // five parts, a wait after each but the last
                expect(reads).toBe(4);
                expect(canvas().style.visibility).toBe('');
                gl.readPixels = rp;
            })
            .then(done, done.fail);
    });

    it('@gl waits with readPixels when the timer query extension has no functions', (done) => {
        let gl, rp;
        let reads = 0;
        plot(data(), layout(PARTS))
            .then(() => {
                fakeTimer('hollow');
                gl = glOf();
                rp = gl.readPixels;
                gl.readPixels = function (x, y, w, h) {
                    if (w === 1 && h === 1) reads++;
                    return rp.apply(gl, arguments);
                };
                return when('full');
            })
            .then(() => {
                expect(reads).toBe(4);
                expect(canvas().style.visibility).toBe('');
                gl.readPixels = rp;
            })
            .then(done, done.fail);
    });

    it('@gl drops the parts that are left when a draw is asked for, and previews again', (done) => {
        let log, timer;
        plot(data(), layout(PARTS))
            .then(() => {
                timer = fakeTimer();
                return wait(200);
            })
            .then(() => {
                expect(timer.begun).toBe(1);
                log = watch(gd);
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.5] });
            })
            .then(() => {
                // the preview is on the canvas, shown; the pending query is let go
                expect(
                    log.elements.map((e) => {
                        return e[1];
                    })
                ).toEqual([250, 126, 63]);
                expect(log.arrays.length).toBe(0);
                expect(canvas().style.visibility).toBe('');
                expect(cover().style.display).toBe('none');
                expect(timer.deleted).toBe(1);
                expect(scene().lod.state).toBe('preview');
                timer.available = true;
                return when('full');
            })
            .then(() => {
                // one full picture, from its start
                expect(log.arrays.length).toBe(7);
                expect(log.arrays[0]).toEqual([log.gl.POINTS, 0, 400]);
                expect(states()).toEqual(['full:settle']);
                timer.restore();
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl settles, loses its context or is purged in the middle of the parts with nothing left pending', (done) => {
        let log, timer;
        plot(data(), layout(PARTS))
            .then(() => {
                timer = fakeTimer();
                return wait(200);
            })
            .then(() => {
                log = watch(gd);
                scene().lod.settle();
                expect(scene().lod.state).toBe('full');
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([1000, 501, 250]);
                expect(canvas().style.visibility).toBe('');
                timer.available = true;
                return wait(100);
            })
            .then(() => {
                expect(log.arrays.length).toBe(3);
                expect(timer.begun).toBe(1);

                // a context loss during the parts
                timer.available = false;
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.6] });
            })
            .then(() => {
                return wait(200);
            })
            .then(function () {
                expect(timer.begun).toBe(2);
                expect(canvas().style.visibility).toBe('hidden');
                // the loss of a canvas that is not this plot's (a released one) changes nothing
                gd.emit('plotly_webglcontextlost', {
                    event: { target: document.createElement('canvas') },
                    layer: 'contextLayer'
                });
                gd.emit('plotly_webglcontextlost', {});
                expect(canvas().style.visibility).toBe('hidden');
                gd.emit('plotly_webglcontextlost', { event: { target: canvas() }, layer: 'contextLayer' });
                expect(canvas().style.visibility).toBe('');
                timer.available = true;
                return wait(100);
            })
            .then(() => {
                expect(timer.begun).toBe(2);

                // a purge during the parts
                timer.available = false;
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.7] });
            })
            .then(() => {
                return wait(200);
            })
            .then(() => {
                expect(timer.begun).toBe(3);
                expect(cover().parentNode).not.toBe(null);
                timer.restore();
                log.restore();
                Plotly.purge(gd);
                expect(gd.querySelector('.gl-lod-cover')).toBe(null);
                return wait(100);
            })
            .then(() => {
                expect(timer.begun).toBe(3);
            })
            .then(done, done.fail);
    });

    // an edit of a fully drawn plot
    it('@gl holds the full picture through an edit: stale, then full, never a preview', (done) => {
        let log, timer, full;
        plot(data(), layout(PARTS))
            .then(() => {
                return when('full');
            })
            .then(() => {
                events.length = 0;
                timer = fakeTimer();
                log = watch(gd);
                return Plotly.restyle(gd, { 'marker.color': 'black' }, [0]);
            })
            .then(() => {
                // the new full picture is drawn at once, in one draw, on the hidden canvas
                expect(scene().lod.state).toBe('stale');
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([1000, 501, 250]);
                expect(log.elements.length).toBe(0);
                expect(canvas().style.visibility).toBe('hidden');
                expect(cover().style.display).toBe('');
                expect(events[0]).toEqual({
                    subplot: 'xy',
                    state: 'stale',
                    stride: 4,
                    shown: 1751,
                    total: 1751,
                    reason: 'plot'
                });
                return wait(100);
            })
            .then(() => {
                expect(scene().lod.state).toBe('stale');
                // a second edit during the hold: still held, drawn again, no event
                log.reset();
                return Plotly.moveTraces(gd, 2, 0);
            })
            .then(() => {
                expect(scene().lod.state).toBe('stale');
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([250, 1000, 501]);
                expect(canvas().style.visibility).toBe('hidden');
                expect(timer.deleted).toBe(1);
                timer.available = true;
                return when('full');
            })
            .then(() => {
                expect(states()).toEqual(['stale:plot', 'full:settle']);
                expect(canvas().style.visibility).toBe('');
                expect(cover().style.display).toBe('none');
                timer.restore();
                log.restore();
                full = pixels();
                return Plotly.relayout(gd, { 'lod.minpoints': 0 });
            })
            .then(() => {
                clear();
                scene().draw();
                expect(differ(full, pixels())).toBe(0);
            })
            .then(done, done.fail);
    });

    it('@gl holds for setHidden, previews for another view, and a view change ends a hold', (done) => {
        let log, timer;
        plot(data(), layout(PARTS))
            .then(() => {
                return when('full');
            })
            .then(() => {
                events.length = 0;
                timer = fakeTimer();
                log = watch(gd);
                // 1250 visible points: every 4th
                scene().setHidden({ 1: true });
                expect(scene().lod.state).toBe('stale');
                expect(
                    log.arrays.map((a) => {
                        return a[2];
                    })
                ).toEqual([1000, 250]);
                expect(canvas().style.visibility).toBe('hidden');

                // a zoom during the hold: the copy goes, a preview is drawn
                log.reset();
                return Plotly.relayout(gd, { 'xaxis.range': [0, 0.5] });
            })
            .then(() => {
                expect(scene().lod.state).toBe('preview');
                expect(
                    log.elements.map((e) => {
                        return e[1];
                    })
                ).toEqual([250, 63]);
                expect(canvas().style.visibility).toBe('');
                expect(cover().style.display).toBe('none');
                timer.available = true;
                return when('full');
            })
            .then(() => {
                expect(states()).toEqual(['stale:plot', 'preview:plot', 'full:settle']);
                // a drag of a fully drawn plot previews
                events.length = 0;
                scene().update({ range: [0.1, 0.1, 0.5, 0.5] });
                require('../../../src/lib/clear_gl_canvases')(gd);
                scene().draw();
                expect(scene().lod.state).toBe('preview');
                expect(canvas().style.visibility).toBe('');
                expect(events[0].reason).toBe('range');
                return when('full');
            })
            .then(() => {
                // a clear that no draw follows: the copy does not stay
                require('../../../src/lib/clear_gl_canvases')(gd);
                expect(canvas().style.visibility).toBe('hidden');
                return wait(30);
            })
            .then(() => {
                expect(canvas().style.visibility).toBe('');
                expect(cover().style.display).toBe('none');
                timer.restore();
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl previews an edit with edits: preview, and holds again with edits: hold', (done) => {
        let log;
        const lod = { minpoints: 1000, budget: 500, settle: 40, slice: 400, edits: 'preview' };
        plot(data(), layout(lod))
            .then(() => {
                return when('full');
            })
            .then(() => {
                events.length = 0;
                log = watch(gd);
                return Plotly.restyle(gd, { 'marker.color': 'black' }, [0]);
            })
            .then(() => {
                expect(scene().lod.state).toBe('preview');
                expect(log.elements.length).toBe(3);
                expect(canvas().style.visibility).toBe('');
                return when('full');
            })
            .then(() => {
                log.reset();
                return Plotly.relayout(gd, { 'lod.edits': 'hold' });
            })
            .then(() => {
                // setting it draws nothing
                expect(log.arrays.length + log.elements.length).toBe(0);
                expect(gd._fullLayout.lod.edits).toBe('hold');
                return Plotly.restyle(gd, { 'marker.color': 'red' }, [0]);
            })
            .then(() => {
                expect(log.elements.length).toBe(0);
                expect(log.arrays.length).toBe(3);
                return when('full');
            })
            .then(() => {
                expect(states()).toEqual(['preview:plot', 'full:settle', 'stale:plot', 'full:settle']);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl waits with readPixels for a held edit when there is no timer query', (done) => {
        plot(data(), layout(PARTS))
            .then(() => {
                return when('full');
            })
            .then(() => {
                events.length = 0;
                fakeTimer(true);
                return Plotly.restyle(gd, { 'marker.color': 'black' }, [0]);
            })
            .then(() => {
                expect(scene().lod.state).toBe('full');
                expect(states()).toEqual(['stale:plot', 'full:settle']);
                expect(canvas().style.visibility).toBe('');
            })
            .then(done, done.fail);
    });

    it('@gl draws every point for an image', (done) => {
        plot(data(), layout({ minpoints: 1000, budget: 500, settle: 100000 }))
            .then(() => {
                return Plotly.toImage(gd, { format: 'png', width: 400, height: 300 });
            })
            .then((url) => {
                expect(url.length).toBeGreaterThan(1000);
                expect(scene().lod.state).toBe('preview');
            })
            .then(done, done.fail);
    });
});
