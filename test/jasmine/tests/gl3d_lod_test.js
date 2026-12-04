const Plotly = require('../../../lib/index');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');
const mouseEvent = require('../assets/mouse_event');

// level of detail while the camera moves: scene.lod

function f32(n, seed) {
    const a = new Float32Array(n);
    let s = seed;
    for (let i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

describe('gl-scatter3d strided discs', () => {
    let gd;

    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function trace3d(n, seed, extra) {
        let t = {
            type: 'scatter3d',
            mode: 'markers',
            x: f32(n, seed),
            y: f32(n, seed + 1),
            z: f32(n, seed + 2),
            marker: { size: 4, color: 'red', line: { width: 0 } }
        };
        for (let k in extra) t[k] = extra[k];
        return t;
    }
    function glplot() {
        return gd._fullLayout.scene._scene.glplot;
    }
    function watch3d() {
        let gl = glplot().gl;
        let log = { elements: [], arrays: [] };
        let de = gl.drawElements;
        let da = gl.drawArrays;
        gl.drawElements = function (mode, count, type) {
            if (mode === gl.POINTS) log.elements.push([count, type]);
            return de.apply(gl, arguments);
        };
        gl.drawArrays = function (mode, first, count) {
            if (mode === gl.POINTS) log.arrays.push(count);
            return da.apply(gl, arguments);
        };
        log.reset = () => {
            log.elements = [];
            log.arrays = [];
        };
        log.restore = () => {
            gl.drawElements = de;
            gl.drawArrays = da;
        };
        return log;
    }
    function frame() {
        glplot().dirty = true;
        glplot().redraw();
    }
    function differ3(a, b) {
        let n = 0;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
        return n;
    }
    function pixels() {
        let gl = glplot().gl;
        const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }

    it('@gl draws every k-th disc of a trace when asked, opaque and translucent, and all of them again after', (done) => {
        let log, full, plain, objs;
        Plotly.newPlot(
            gd,
            [
                trace3d(1000, 1),
                trace3d(501, 4, { marker: { size: 4, color: 'blue', opacity: 0.5, line: { width: 0 } } })
            ],
            { width: 400, height: 300, scene: { bgcolor: '#ffffff', markerrender: 'auto' } }
        )
            .then(() => {
                objs = glplot().objects;
                expect(
                    objs.map((o) => {
                        return o.lodPoints();
                    })
                ).toEqual([1000, 501]);
                // no alpha to coverage: the thinned frame is compared with a full one
                objs.forEach((o) => {
                    o.discA2C = false;
                });
                log = watch3d();
                frame();
                plain = log.arrays.slice();
                expect(log.elements.length).toBe(0);
                full = pixels();
                log.reset();
                objs.forEach((o) => {
                    o.lodStride = 8;
                });
                frame();
                let gl = glplot().gl;
                // every draw of the two traces for the picture is thinned (the pick pass, drawArrays, is not)
                const counts = log.elements.map((e) => {
                    return e[0];
                });
                expect(counts.indexOf(125)).not.toBe(-1);
                expect(counts.indexOf(63)).not.toBe(-1);
                expect(
                    counts.filter((c) => {
                        return c !== 125 && c !== 63;
                    })
                ).toEqual([]);
                expect(counts.length).toBeGreaterThan(2);
                log.elements.forEach((e) => {
                    expect(e[1]).toBe(gl.UNSIGNED_INT);
                });
                const thin = pixels();
                expect(differ3(full, thin)).toBeGreaterThan(1000);

                // the same stride again: no new index buffer
                let uploads = 0;
                const bd = gl.bufferData;
                gl.bufferData = function (target) {
                    if (target === gl.ELEMENT_ARRAY_BUFFER) uploads++;
                    return bd.apply(gl, arguments);
                };
                frame();
                expect(uploads).toBe(0);
                gl.bufferData = bd;

                log.reset();
                objs.forEach((o) => {
                    o.lodStride = 0;
                });
                frame();
                // the draws of before
                expect(log.elements.length).toBe(0);
                expect(log.arrays).toEqual(plain);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl draws thinned translucent discs as dense as all of them, and thinned opaque discs as before', (done) => {
        // no axes: only the discs are compared
        const axis = { range: [0, 1], autorange: false, visible: false };
        const layout = {
            width: 400,
            height: 300,
            scene: { bgcolor: '#ffffff', markerrender: 'auto', xaxis: axis, yaxis: axis, zaxis: axis }
        };
        // 64 discs of opacity 0.1 on one place: 8 of them with the opacity of 8 discs each cover the same
        const pile = {
            type: 'scatter3d',
            mode: 'markers',
            x: new Float32Array(64).fill(0.5),
            y: new Float32Array(64).fill(0.5),
            z: new Float32Array(64).fill(0.5),
            marker: { size: 30, color: 'red', opacity: 0.1, line: { width: 0 } }
        };
        const opaque = trace3d(1000, 1);
        let at, full, thin;
        // the camera glides to its place after a plot: wait until it rests
        const rest = () => new Promise((r) => setTimeout(r, 700));
        Plotly.newPlot(gd, [pile], layout)
            .then(rest)
            .then(() => {
                expect(glplot().objects[0].lodPoints()).toBe(64);
                frame();
                full = pixels();
                // the pixel with the most red over the white ground: the lowest green
                at = 1;
                for (let i = 1; i < full.length; i += 4) if (full[i] < full[at]) at = i;
                expect(full[at]).toBeLessThan(40);

                glplot().objects[0].lodStride = 8;
                frame();
                thin = pixels();
                expect(Math.abs(thin[at] - full[at])).toBeLessThan(17);
                // (without the denser alpha, 8 discs of opacity 0.1 leave the green at about 110)

                return Plotly.react(gd, [opaque], layout);
            })
            .then(rest)
            .then(() => {
                const gl = glplot().gl;
                glplot().objects.forEach((o) => {
                    o.discA2C = false;
                    o.lodStride = 16;
                });
                frame();
                thin = pixels();
                // the same thinned draw with the stride of the shader set to 1, which turns the denser alpha off:
                // opaque discs have the same pixels
                const u1f = gl.uniform1f;
                let replaced = 0;
                gl.uniform1f = function (loc, v) {
                    if (v === 16) {
                        replaced++;
                        v = 1;
                    }
                    return u1f.call(gl, loc, v);
                };
                frame();
                gl.uniform1f = u1f;
                expect(replaced).toBeGreaterThan(0);
                expect(differ3(pixels(), thin)).toBe(0);
            })
            .then(done, done.fail);
    });

    it('@gl draws a thinned translucent cloud about as dense as the full one with scene.oit auto', (done) => {
        const mean = (px) => {
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) sum += px[i + 1];
            return sum / (px.length / 4);
        };
        Plotly.newPlot(
            gd,
            [trace3d(40000, 1, { marker: { size: 6, color: 'red', opacity: 0.2, line: { width: 0 } } })],
            { width: 400, height: 300, scene: { bgcolor: '#ffffff', markerrender: 'disc', oit: 'auto' } }
        )
            .then(() => {
                const objs = glplot().objects;
                expect(gd._fullLayout.scene._scene.getOITStatus().mode).toBe('D');
                expect(objs[0].lodPoints()).toBe(40000);
                frame();
                // green is 255 on the background and 0 under an opaque red cover
                const full = mean(pixels());
                objs[0].lodStride = 8;
                frame();
                const thin = mean(pixels());
                // an eighth of the discs at the same alpha would leave most of the cover out
                expect(full).toBeLessThan(235);
                expect(Math.abs(thin - full)).toBeLessThan(6);
            })
            .then(done, done.fail);
    });

    it('@gl never thins the pick pass, and has no discs to thin for glyph markers', (done) => {
        let log;
        Plotly.newPlot(gd, [trace3d(1000, 1), trace3d(300, 4, { marker: { size: 4, symbol: 'square' } })], {
            width: 400,
            height: 300,
            scene: { markerrender: 'auto' }
        })
            .then(() => {
                const objs = glplot().objects;
                expect(
                    objs.map((o) => {
                        return o.lodPoints();
                    })
                ).toEqual([1000, 0]);
                objs.forEach((o) => {
                    o.lodStride = 8;
                });
                log = watch3d();
                objs[0].drawPick({
                    model: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
                    view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
                    projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                });
                expect(log.elements.length).toBe(0);
                expect(log.arrays).toEqual([1000]);
                log.restore();
            })
            .then(done, done.fail);
    });
});

describe('gl3d scene.lod', () => {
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

    function trace3d(n, seed, extra) {
        const t = {
            type: 'scatter3d',
            mode: 'markers',
            x: f32(n, seed),
            y: f32(n, seed + 1),
            z: f32(n, seed + 2),
            marker: { size: 4, color: 'red', line: { width: 0 } }
        };
        for (let k in extra) t[k] = extra[k];
        return t;
    }
    function data() {
        return [
            trace3d(1000, 1),
            trace3d(501, 4, { marker: { size: 4, color: 'blue', opacity: 0.5, line: { width: 0 } } })
        ];
    }
    function layout(lod) {
        const scene = { bgcolor: '#ffffff', markerrender: 'auto', camera: { eye: { x: 1.5, y: 1.5, z: 1.5 } } };
        if (lod) scene.lod = JSON.parse(JSON.stringify(lod));
        return { width: 400, height: 300, scene: scene };
    }
    const LOD = { minpoints: 1000, budget: 200, maxstride: 64, settle: 80 };
    function scene() {
        return gd._fullLayout.scene._scene;
    }
    function glplot() {
        return scene().glplot;
    }
    function wait(ms) {
        return new Promise((r) => {
            setTimeout(r, ms);
        });
    }
    function when(state) {
        return new Promise((resolve, reject) => {
            const t0 = Date.now();
            (function poll() {
                if (scene().getLOD().state === state) resolve();
                else if (Date.now() - t0 > 3000)
                    reject(new Error('never ' + state + ', still ' + scene().getLOD().state));
                else setTimeout(poll, 5);
            })();
        });
    }
    function watch3d() {
        const gl = glplot().gl;
        let log = { elements: [], arrays: [] };
        const de = gl.drawElements;
        const da = gl.drawArrays;
        gl.drawElements = function (mode, count) {
            if (mode === gl.POINTS) log.elements.push(count);
            return de.apply(gl, arguments);
        };
        gl.drawArrays = function (mode, first, count) {
            if (mode === gl.POINTS) log.arrays.push(count);
            return da.apply(gl, arguments);
        };
        log.reset = () => {
            log.elements = [];
            log.arrays = [];
        };
        log.restore = () => {
            gl.drawElements = de;
            gl.drawArrays = da;
        };
        return log;
    }
    function moveCamera(x) {
        return Plotly.relayout(gd, { 'scene.camera.eye': { x: x, y: 1.5, z: 1.5 } });
    }
    function plot(lod, config) {
        return Plotly.newPlot(gd, data(), layout(lod), config).then(() => {
            gd.on('plotly_lod', (e) => {
                events.push(e);
            });
        });
    }

    it('@gl thins the discs while the camera moves, with no pick pass, and draws them all at rest', (done) => {
        let log;
        let picks;
        const pickDraws = () => glplot().pickStats.draws;
        plot(LOD)
            .then(() => {
                return wait(800);
            })
            .then(() => {
                // at rest after the open every disc is drawn: 1501 discs, budget 200, stride 8
                expect(gd._fullLayout.scene.lod).toEqual(LOD);
                expect(scene().getLOD().state).toBe('full');
                expect(scene().getLOD().stride).toBe(8);
                expect(scene().getLOD().total).toBe(1501);
                // The pick pass is drawn only for a pointer query.
                glplot().pickIdleDelay = 0;
                mouseEvent('mousemove', 200, 150);
                picks = pickDraws();
                events.length = 0;
                log = watch3d();
                return moveCamera(1.7);
            })
            .then(() => {
                return when('preview');
            })
            .then(() => {
                return wait(30);
            })
            .then(() => {
                expect(log.elements.length).toBeGreaterThan(1);
                expect(
                    log.elements.filter((c) => {
                        return c !== 125 && c !== 63;
                    })
                ).toEqual([]);
                expect(log.arrays.length).toBe(0);
                expect(events[0]).toEqual({
                    subplot: 'scene',
                    state: 'preview',
                    stride: 8,
                    shown: 188,
                    total: 1501,
                    reason: 'camera'
                });
                // a second move restarts the wait
                return moveCamera(1.9);
            })
            .then(() => {
                return wait(40);
            })
            .then(() => {
                expect(scene().getLOD().state).toBe('preview');
                // no pick pass in a preview, also for a pointer query: it would draw every disc with drawArrays
                mouseEvent('mousemove', 210, 150);
                expect(log.arrays.length).toBe(0);
                expect(pickDraws()).toBe(picks);
                log.reset();
                return when('full');
            })
            .then(() => {
                return wait(30);
            })
            .then(() => {
                expect(log.arrays.indexOf(1000)).not.toBe(-1);
                expect(log.arrays.indexOf(501)).not.toBe(-1);
                expect(
                    events.map((e) => {
                        return e.state + ':' + e.reason;
                    })
                ).toEqual(['preview:camera', 'full:settle']);
                // the full frame draws no pick pass, and the next pointer query draws one: every disc once more
                expect(pickDraws()).toBe(picks);
                const before = log.arrays.filter((c) => c === 501).length;
                mouseEvent('mousemove', 220, 155);
                expect(pickDraws()).toBe(picks + 1);
                expect(log.arrays.filter((c) => c === 501).length).toBe(before + 1);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl draws every disc at once on settle()', (done) => {
        let log;
        plot({ minpoints: 1000, budget: 200, settle: 100000 })
            .then(() => {
                return wait(800);
            })
            .then(() => {
                return moveCamera(1.7);
            })
            .then(() => {
                return when('preview');
            })
            .then(() => {
                log = watch3d();
                scene().getLOD().settle();
                expect(scene().getLOD().state).toBe('full');
                expect(log.arrays.indexOf(1000)).not.toBe(-1);
                expect(log.elements.length).toBe(0);
                log.restore();
            })
            .then(done, done.fail);
    });

    it('@gl is off without scene.lod, below minpoints and in a static plot', (done) => {
        let log;
        plot(null)
            .then(() => {
                return wait(800);
            })
            .then(() => {
                expect(gd._fullLayout.scene.lod).toBeUndefined();
                expect(scene().getLOD().state).toBe('off');
                log = watch3d();
                return moveCamera(1.7);
            })
            .then(() => {
                return wait(150);
            })
            .then(() => {
                expect(log.elements.length).toBe(0);
                expect(log.arrays.indexOf(1000)).not.toBe(-1);
                expect(events.length).toBe(0);
                log.restore();
                return plot({ minpoints: 5000, budget: 200 });
            })
            .then(() => {
                return wait(800);
            })
            .then(() => {
                return moveCamera(1.7);
            })
            .then(() => {
                return wait(150);
            })
            .then(() => {
                expect(scene().getLOD().state).toBe('off');
                expect(scene().getLOD().total).toBe(1501);
                return plot(LOD, { staticPlot: true });
            })
            .then(() => {
                expect(glplot().lod).toBe(null);
            })
            .then(done, done.fail);
    });
});
