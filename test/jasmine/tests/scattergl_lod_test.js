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
