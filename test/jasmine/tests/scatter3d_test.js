var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');
var Color = require('../../../src/components/color');

var Scatter3D = require('../../../src/traces/scatter3d');

var d3SelectAll = require('../../strict-d3').selectAll;
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

var delay = require('../assets/delay');
var mouseEvent = require('../assets/mouse_event');

function countCanvases() {
    return d3SelectAll('canvas').size();
}

describe('Scatter3D defaults', function() {
    'use strict';

    var defaultColor = '#d3d3d3';

    function _supply(traceIn, layoutEdits) {
        var traceOut = { visible: true };
        var layout = Lib.extendFlat({ _dataLength: 1 }, layoutEdits);

        Scatter3D.supplyDefaults(traceIn, traceOut, defaultColor, layout);
        return traceOut;
    }

    var base = {
        x: [1, 2, 3],
        y: [1, 2, 3],
        z: [1, 2, 1]
    };

    it('should make marker.color inherit from line.color (scalar case)', function() {
        var out = _supply(Lib.extendFlat({}, base, {
            line: { color: 'red' }
        }));

        expect(out.line.color).toEqual('red');
        expect(out.marker.color).toEqual('red');
        expect(out.marker.line.color).toBe(Color.defaultLine, 'but not marker.line.color');
    });

    it('should make marker.color inherit from line.color (array case)', function() {
        var color = [1, 2, 3];

        var out = _supply(Lib.extendFlat({}, base, {
            line: { color: color }
        }));

        expect(out.line.color).toBe(color);
        expect(out.marker.color).toBe(color);
        expect(out.marker.line.color).toBe(Color.defaultLine, 'but not marker.line.color');
    });

    it('should make line.color inherit from marker.color if scalar)', function() {
        var out = _supply(Lib.extendFlat({}, base, {
            marker: { color: 'red' }
        }));

        expect(out.line.color).toEqual('red');
        expect(out.marker.color).toEqual('red');
        expect(out.marker.line.color).toBe(Color.defaultLine);
    });

    it('should not make line.color inherit from marker.color if array', function() {
        var color = [1, 2, 3];

        var out = _supply(Lib.extendFlat({}, base, {
            marker: { color: color }
        }));

        expect(out.line.color).toBe(defaultColor);
        expect(out.marker.color).toBe(color);
        expect(out.marker.line.color).toBe(Color.defaultLine);
    });

    it('should default alwaysontop to false', function() {
        expect(_supply(Lib.extendFlat({}, base)).alwaysontop).toBe(false);
        expect(_supply(Lib.extendFlat({ alwaysontop: true }, base)).alwaysontop).toBe(true);
    });

    it('should inherit layout.calendar', function() {
        var out = _supply(base, {calendar: 'islamic'});

        // we always fill calendar attributes, because it's hard to tell if
        // we're on a date axis at this point.
        expect(out.xcalendar).toBe('islamic');
        expect(out.ycalendar).toBe('islamic');
        expect(out.zcalendar).toBe('islamic');
    });

    it('should take its own calendars', function() {
        var traceIn = Lib.extendFlat({}, base, {
            xcalendar: 'coptic',
            ycalendar: 'ethiopian',
            zcalendar: 'mayan'
        });
        var out = _supply(traceIn, {calendar: 'islamic'});

        expect(out.xcalendar).toBe('coptic');
        expect(out.ycalendar).toBe('ethiopian');
        expect(out.zcalendar).toBe('mayan');
    });
});

describe('Test scatter3d interactions:', function() {
    var gd;

    beforeEach(function() {
        gd = createGraphDiv();
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 12000;
    });

    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    // lines, markers, text, error bars and surfaces each
    // correspond to one glplot object
    var mock = require('../../image/mocks/gl3d_marker-arrays.json');
    var mock2 = Lib.extendDeep({}, mock);
    mock2.data[0].mode = 'lines+markers+text';
    mock2.data[0].error_z = { value: 10 };
    mock2.data[0].surfaceaxis = 2;
    mock2.layout.showlegend = true;

    it('@gl should be able to reversibly change trace type', function(done) {
        var _mock = Lib.extendDeep({}, mock2);
        var sceneLayout = { aspectratio: { x: 1, y: 1, z: 1 } };

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            expect(countCanvases()).toEqual(1);
            expect(gd.layout.scene).toEqual(sceneLayout);
            expect(gd.layout.xaxis === undefined).toBe(true);
            expect(gd.layout.yaxis === undefined).toBe(true);
            expect(gd._fullLayout._has('gl3d')).toBe(true);
            expect(gd._fullLayout.scene._scene).toBeDefined();
            expect(gd._fullLayout.scene._scene.camera).toBeDefined(true);

            return Plotly.restyle(gd, 'type', 'scatter');
        })
        .then(function() {
            expect(countCanvases()).toEqual(0);
            expect(gd.layout.scene).toEqual(sceneLayout);
            expect(gd.layout.xaxis).toBeDefined();
            expect(gd.layout.yaxis).toBeDefined();
            expect(gd._fullLayout._has('gl3d')).toBe(false);
            expect(gd._fullLayout.scene === undefined).toBe(true);

            return Plotly.restyle(gd, 'type', 'scatter3d');
        })
        .then(function() {
            expect(countCanvases()).toEqual(1);
            expect(gd.layout.scene).toEqual(sceneLayout);
            expect(gd.layout.xaxis).toBeDefined();
            expect(gd.layout.yaxis).toBeDefined();
            expect(gd._fullLayout._has('gl3d')).toBe(true);
            expect(gd._fullLayout.scene._scene).toBeDefined();
        })
        .then(done, done.fail);
    });

    it('@gl should be able to delete the last trace', function(done) {
        var _mock = Lib.extendDeep({}, mock2);

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            return Plotly.deleteTraces(gd, [0]);
        })
        .then(function() {
            expect(countCanvases()).toEqual(0);
            expect(gd._fullLayout._has('gl3d')).toBe(false);
            expect(gd._fullLayout.scene === undefined).toBe(true);
        })
        .then(done, done.fail);
    });

    it('@gl should be able to toggle visibility', function(done) {
        var _mock = Lib.extendDeep({}, mock2);
        _mock.data[0].x = [0, 1, 3];
        _mock.data[0].y = [0, 1, 2];
        _mock.data.push({
            type: 'surface',
            z: [[1, 2, 3], [1, 2, 3], [2, 1, 2]]
        }, {
            type: 'mesh3d',
            x: [0, 1, 2, 0], y: [0, 0, 1, 2], z: [0, 2, 0, 1],
            i: [0, 0, 0, 1], j: [1, 2, 3, 2], k: [2, 3, 1, 3]
        });

        // scatter3d traces are made of 5 gl-vis objects,
        // surface and mesh3d are made of 1 gl-vis object each.
        var order0 = [0, 0, 0, 0, 0, 1, 2];

        function assertObjects(expected) {
            var objects = gd._fullLayout.scene._scene.glplot.objects;
            var actual = objects.map(function(o) {
                return o._trace.data.index;
            });

            expect(actual).toEqual(expected);
        }

        Plotly.newPlot(gd, _mock)
        .then(function() {
            assertObjects(order0);

            return Plotly.restyle(gd, 'visible', 'legendonly');
        })
        .then(function() {
            assertObjects([]);

            return Plotly.restyle(gd, 'visible', true);
        })
        .then(function() {
            assertObjects(order0);

            return Plotly.restyle(gd, 'visible', false, [0]);
        })
        .then(function() {
            assertObjects([1, 2]);

            return Plotly.restyle(gd, 'visible', true, [0]);
        })
        .then(function() {
            assertObjects(order0);

            return Plotly.restyle(gd, 'visible', 'legendonly', [1]);
        })
        .then(function() {
            assertObjects([0, 0, 0, 0, 0, 2]);

            return Plotly.restyle(gd, 'visible', true, [1]);
        })
        .then(function() {
            assertObjects(order0);
        })
        .then(done, done.fail);
    });

    it('@gl should avoid passing blank texts to webgl', function(done) {
        function assertIsFilled(msg) {
            var fullLayout = gd._fullLayout;
            expect(fullLayout.scene._scene.glplot.objects[0].glyphBuffer.length).not.toBe(0, msg);
        }
        Plotly.newPlot(gd, [{
            type: 'scatter3d',
            mode: 'text',
            x: [1, 2, 3],
            y: [2, 3, 1],
            z: [3, 1, 2]
        }])
        .then(function() {
            assertIsFilled('not to be empty text');
        })
        .then(done, done.fail);
    });

    it('@gl should avoid passing empty lines to webgl', function(done) {
        var obj;

        Plotly.newPlot(gd, [{
            type: 'scatter3d',
            mode: 'lines',
            x: [1],
            y: [2],
            z: [3]
        }])
        .then(function() {
            obj = gd._fullLayout.scene._scene.glplot.objects[0];
            spyOn(obj.vao, 'draw').and.callThrough();

            expect(obj.vertexCount).toBe(0, '# of vertices');

            return Plotly.restyle(gd, 'line.color', 'red');
        })
        .then(function() {
            expect(obj.vertexCount).toBe(0, '# of vertices');
            // calling this with no vertex causes WebGL warnings,
            // see https://github.com/plotly/plotly.js/issues/1976
            expect(obj.vao.draw).toHaveBeenCalledTimes(0);
        })
        .then(done, done.fail);
    });

    it('@gl should allocate glyph outline vertices only when marker.line.width is above 0', function(done) {
        var obj;
        var fillCount;

        Plotly.newPlot(gd, [{
            type: 'scatter3d',
            mode: 'markers',
            x: [1, 2, 3],
            y: [2, 3, 1],
            z: [3, 1, 2],
            marker: {symbol: 'square', size: 10}
        }])
        .then(function() {
            obj = gd._fullLayout.scene._scene.glplot.objects[0];

            fillCount = obj.vertexCount;

            expect(fillCount).toBeGreaterThan(0, '# of fill vertices');
            expect(obj.lineVertexCount).toBe(0, '# of outline vertices, no outline');

            return Plotly.restyle(gd, 'marker.line.width', 2);
        })
        .then(function() {
            expect(obj.vertexCount).toBe(fillCount, '# of fill vertices');
            expect(obj.lineVertexCount).toBeGreaterThan(0, '# of outline vertices, with outline');

            return Plotly.restyle(gd, 'marker.line.width', 0);
        })
        .then(function() {
            expect(obj.lineVertexCount).toBe(0, '# of outline vertices, outline removed');
        })
        .then(done, done.fail);
    });

    it('@gl should only accept texts for textposition otherwise textposition is set to middle center before passing to webgl', function(done) {
        Plotly.newPlot(gd, [{
            type: 'scatter3d',
            mode: 'markers+text+lines',
            x: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
            y: [-1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11, -12, -13, -14, -15, -16],
            z: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
            text: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p'],
            textposition: ['left top', 'right top', 'left bottom', 'right bottom', null, undefined, true, false, [], {}, NaN, Infinity, 0, 1.2]
        }])
        .then(function() {
            var AllTextpositions = gd._fullData[0].textposition;

            expect(AllTextpositions[0]).toBe('top left', 'is not top left');
            expect(AllTextpositions[1]).toBe('top right', 'is not top right');
            expect(AllTextpositions[2]).toBe('bottom left', 'is not bottom left');
            expect(AllTextpositions[3]).toBe('bottom right', 'is not bottom right');
            for(var i = 4; i < AllTextpositions.length; i++) {
                expect(AllTextpositions[i]).toBe('middle center', 'is not middle center');
            }
        })
        .then(done, done.fail);
    });

    it('@gl should change marker opacity when restyle is called', function(done) {
        Plotly.newPlot(
            gd,
            [
                {
                    type: 'scatter3d',
                    x: [0],
                    y: [0],
                    z: [0],
                    mode: 'markers',
                },
            ]
        ).then(function() {
            Plotly.restyle(gd, 'opacity', 0.5).then(function() {
                expect(gd._fullLayout.scene._scene.glplot.objects[0].hasAlpha).toEqual(true);
            });
        })
        .then(done, done.fail);
    });

    it('@gl markers should be transparent when marker.opacity is 0', function(done) {
        Plotly.newPlot(gd, [
            {
                type: 'scatter3d',
                x: [0],
                y: [0],
                z: [0],
                mode: 'markers',
                marker: { opacity: 0 }
            },
        ])
        .then(function() {
            expect(gd._fullLayout.scene._scene.glplot.objects[0].opacity).toEqual(0);
        })
        .then(done, done.fail);
    });

    describe('order independent transparency', function() {
        // a red marker at z=+0.5 and a blue marker at z=-0.5 on the line of sight
        function plot(eyez, opacity, oit) {
            const scene = {
                xaxis: { range: [-1, 1], visible: false },
                yaxis: { range: [-1, 1], visible: false },
                zaxis: { range: [-1, 1], visible: false },
                bgcolor: 'white',
                aspectmode: 'cube',
                camera: {
                    eye: { x: 0, y: 0, z: eyez },
                    up: { x: 0, y: 1, z: 0 },
                    projection: { type: 'orthographic' }
                }
            };
            if (oit) scene.oit = oit;
            return Plotly.react(
                gd,
                [
                    {
                        type: 'scatter3d',
                        mode: 'markers',
                        x: [0, 0],
                        y: [0, 0],
                        z: [0.5, -0.5],
                        marker: { size: 60, opacity: opacity, color: ['red', 'blue'], line: { width: 0 } }
                    }
                ],
                {
                    width: 400,
                    height: 400,
                    margin: { l: 0, r: 0, t: 0, b: 0 },
                    paper_bgcolor: 'white',
                    uirevision: Math.random(),
                    scene: scene
                }
            ).then(delay(400));
        }

        const glplot = () => gd._fullLayout.scene._scene.glplot;
        const status = () => gd._fullLayout.scene._scene.getOITStatus();

        function readPixels() {
            const gl = glplot().gl;
            glplot().redraw();
            const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
        }

        // mean colour of the 11 by 11 pixels at the centre
        function centre() {
            const gl = glplot().gl;
            glplot().redraw();
            const px = new Uint8Array(11 * 11 * 4);
            gl.readPixels((gl.drawingBufferWidth / 2 | 0) - 5, (gl.drawingBufferHeight / 2 | 0) - 5, 11, 11, gl.RGBA, gl.UNSIGNED_BYTE, px);
            const mean = [0, 0, 0];
            for (let i = 0; i < 121; i++) for (let c = 0; c < 3; c++) mean[c] += px[4 * i + c] / 121;
            return mean;
        }

        function expectNear(got, want) {
            for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(want[i], -0.8, 'channel ' + i + ': ' + got + ' vs ' + want);
        }

        afterEach(function() {
            window.__plotlyOITTestHooks = null;
        });

        it('@gl scene.oit auto orders red over blue from either side', function(done) {
            plot(2.5, 0.5, 'auto')
                .then(function() {
                    expect(status().mode).toBe('D');
                    expectNear(centre(), [192, 64, 128]);
                    return plot(-2.5, 0.5, 'auto');
                })
                .then(function() {
                    expectNear(centre(), [128, 64, 192]);
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit auto gives the exact over operator at opacity 0.3 and 0.8', function(done) {
            plot(2.5, 0.3, 'auto')
                .then(function() {
                    expectNear(centre(), [201, 125, 179]);
                    return plot(2.5, 0.8, 'auto');
                })
                .then(function() {
                    expectNear(centre(), [214, 10, 51]);
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit off blends in draw order and opaque scenes skip the new passes', function(done) {
            plot(2.5, 0.5)
                .then(function() {
                    expect(status().mode).toBe('legacy');
                    expect(status().reason).toBe('off');
                    expectNear(centre(), [128, 64, 192]);
                    return plot(2.5, 1, 'auto');
                })
                .then(function() {
                    expect(status().mode).toBe('none');
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit auto falls back to the draw order pass without float render targets', function(done) {
            let off;
            const events = [];
            plot(2.5, 0.5, 'off')
                .then(function() {
                    off = readPixels();
                    window.__plotlyOITTestHooks = { disableExt: ['WEBGL_color_buffer_float', 'EXT_color_buffer_half_float'] };
                    gd.on('plotly_oitstatus', (s) => events.push(s));
                    glplot().resetOIT();
                    glplot().setOIT('auto');
                })
                .then(delay(200))
                .then(function() {
                    expect(status().mode).toBe('legacy');
                    expect(status().tier).toBe(4);
                    expect(status().reason).toBe('no-float-target');
                    expect(events.length).toBeGreaterThan(0);
                    const px = readPixels();
                    let diff = 0;
                    for (let i = 0; i < px.length; i++) if (px[i] !== off[i]) diff++;
                    expect(diff).toBe(0, 'the last tier must equal the draw order pixels');
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit auto falls back when the render targets cannot be allocated', function(done) {
            plot(2.5, 0.5, 'off')
                .then(function() {
                    window.__plotlyOITTestHooks = { failAlloc: true };
                    glplot().resetOIT();
                    glplot().setOIT('auto');
                })
                .then(delay(200))
                .then(function() {
                    expect(status().mode).toBe('legacy');
                    expect(status().reason).toBe('alloc-failed');
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit auto uses global depth nodes without MIN blending', function(done) {
            window.__plotlyOITTestHooks = { disableExt: ['EXT_blend_minmax'] };
            plot(2.5, 0.5, 'auto')
                .then(function() {
                    expect(status().mode).toBe('D2');
                    expect(status().reason).toBe('no-minmax-anchor');
                    expectNear(centre(), [192, 64, 128]);
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit auto without multiple render targets takes extra passes for the same picture', function(done) {
            let ref;
            plot(2.5, 0.5, 'auto')
                .then(function() {
                    ref = readPixels();
                    window.__plotlyOITTestHooks = { disableExt: ['WEBGL_draw_buffers'] };
                    glplot().resetOIT();
                    glplot().setOIT('auto');
                })
                .then(delay(200))
                .then(function() {
                    expect(status().mrt).toBe(false);
                    expect(status().passes).toBeGreaterThan(3);
                    const px = readPixels();
                    let worst = 0;
                    for (let i = 0; i < px.length; i++) worst = Math.max(worst, Math.abs(px[i] - ref[i]));
                    expect(worst).not.toBeGreaterThan(1);
                })
                .then(done, done.fail);
        });

        it('@gl scene.oit switches at run time and emits plotly_oitstatus', function(done) {
            const modes = [];
            plot(2.5, 0.5, 'off')
                .then(function() {
                    gd.on('plotly_oitstatus', (s) => modes.push(s.mode));
                    return Plotly.relayout(gd, 'scene.oit', 'auto');
                })
                .then(delay(300))
                .then(function() {
                    expect(status().mode).toBe('D');
                    expect(modes).toContain('D');
                    expectNear(centre(), [192, 64, 128]);
                })
                .then(done, done.fail);
        });
    });

    describe('alwaysontop', function() {
        const W = 300;
        const H = 300;

        // 3000 translucent red markers around the origin and one opaque black marker behind most of them
        function traces(top, onlyMarker) {
            const x = [];
            const y = [];
            const z = [];
            let seed = 7;
            const rnd = () => {
                seed = (seed * 16807) % 2147483647;
                return seed / 2147483647 - 0.5;
            };
            for (let i = 0; i < 3000; i++) {
                x.push(rnd() * 1.6);
                y.push(rnd() * 1.6);
                z.push(rnd() * 1.6);
            }
            const cloud = {
                type: 'scatter3d',
                mode: 'markers',
                x: x,
                y: y,
                z: z,
                hoverinfo: 'skip',
                marker: { size: 8, color: 'rgb(220,40,40)', opacity: 0.6, line: { width: 0 } }
            };
            const focus = {
                type: 'scatter3d',
                mode: 'markers',
                x: [0],
                y: [0],
                z: [-0.3],
                alwaysontop: top,
                marker: { size: 30, color: 'black', line: { width: 0 } }
            };
            return onlyMarker ? [focus] : [cloud, focus];
        }

        function plot(data, oit) {
            return Plotly.react(gd, data, {
                width: W,
                height: H,
                margin: { l: 0, r: 0, t: 0, b: 0 },
                paper_bgcolor: 'white',
                showlegend: false,
                uirevision: Math.random(),
                scene: {
                    oit: oit,
                    bgcolor: 'white',
                    xaxis: { range: [-1, 1], visible: false },
                    yaxis: { range: [-1, 1], visible: false },
                    zaxis: { range: [-1, 1], visible: false },
                    aspectmode: 'cube',
                    camera: {
                        eye: { x: 0, y: 0, z: 2.5 },
                        up: { x: 0, y: 1, z: 0 },
                        projection: { type: 'orthographic' }
                    }
                }
            }).then(delay(400));
        }

        function pixels() {
            const glplot = gd._fullLayout.scene._scene.glplot;
            const gl = glplot.gl;
            glplot.redraw();
            const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, px: px };
        }

        const isBlack = (p, i) => p.px[4 * i] === 0 && p.px[4 * i + 1] === 0 && p.px[4 * i + 2] === 0;

        ['off', 'auto'].forEach(function(oit) {
            it('@gl draws the marker on top of the translucent cloud with scene.oit ' + oit, function(done) {
                let without;
                let footprint;
                plot(traces(false), oit)
                    .then(function() {
                        without = pixels();
                        return plot(traces(false, true), oit);
                    })
                    .then(function() {
                        const p = pixels();
                        footprint = [];
                        for (let i = 0; i < p.w * p.h; i++) footprint.push(isBlack(p, i));
                        const covered = footprint.filter(Boolean).length;
                        expect(covered).toBeGreaterThan(400);
                        const hidden = footprint.filter((f, i) => f && !isBlack(without, i)).length;
                        expect(hidden).toBeGreaterThan(covered * 0.5);
                        return plot(traces(true), oit);
                    })
                    .then(function() {
                        const withTop = pixels();
                        const notBlack = footprint.filter((f, i) => f && !isBlack(withTop, i)).length;
                        expect(notBlack).toBe(0, 'every pixel of the marker shows its own color');

                        // outside the marker, dilated by 2 px for the soft edge, nothing changes
                        let changed = 0;
                        for (let i = 0; i < withTop.w * withTop.h; i++) {
                            const cx = i % withTop.w;
                            const cy = (i / withTop.w) | 0;
                            let near = false;
                            for (let dy = -2; dy <= 2 && !near; dy++) {
                                for (let dx = -2; dx <= 2; dx++) {
                                    if (footprint[(cy + dy) * withTop.w + cx + dx]) {
                                        near = true;
                                        break;
                                    }
                                }
                            }
                            if (near) continue;
                            for (let c = 0; c < 3; c++) {
                                if (withTop.px[4 * i + c] !== without.px[4 * i + c]) {
                                    changed++;
                                    break;
                                }
                            }
                        }
                        expect(changed).toBe(0, 'pixels outside the marker are unchanged');
                    })
                    .then(done, done.fail);
            });
        });

        it('@gl a marker with alwaysontop stays pickable', function(done) {
            const hovered = [];
            plot(traces(true, true), 'off')
                .then(function() {
                    gd.on('plotly_hover', (e) => hovered.push(e.points[0].curveNumber));
                })
                .then(delay(20))
                .then(function() {
                    mouseEvent('mouseover', 0, 0);
                    mouseEvent('mouseover', W / 2, H / 2);
                })
                .then(delay(100))
                .then(function() {
                    expect(hovered.length).toBeGreaterThan(0);
                })
                .then(done, done.fail);
        });
    });

    describe('circle markers as discs:', function() {
        function point(marker, extra) {
            return Lib.extendFlat({
                type: 'scatter3d',
                mode: 'markers',
                x: [1, 2, 3],
                y: [2, 3, 1],
                z: [3, 1, 2],
                marker: marker
            }, extra || {});
        }

        function scatterPlot() {
            return gd._fullLayout.scene._scene.traces[gd._fullData[0].uid].scatterPlot;
        }

        function plot(marker, markerrender, extra) {
            return Plotly.newPlot(gd, [point(marker, extra)], {scene: {markerrender: markerrender}});
        }

        it('@gl should draw glyph meshes by default', function(done) {
            Plotly.newPlot(gd, [point({size: 10})])
            .then(function() {
                expect(scatterPlot().discActive).toBe(false);
                expect(scatterPlot().vertexCount).toBeGreaterThan(3, '# of vertices');
            })
            .then(done, done.fail);
        });

        it('@gl should draw one vertex per circle with markerrender auto and disc, and a glyph mesh with glyph', function(done) {
            plot({size: 10}, 'auto')
            .then(function() {
                var o = scatterPlot();
                expect(o.discActive).toBe(true, 'auto');
                expect(o.vertexCount).toBe(3, 'auto, # of vertices');
                expect(o.lineVertexCount).toBe(0, 'auto, # of outline vertices');
                return plot({size: 10}, 'disc');
            })
            .then(function() {
                expect(scatterPlot().discActive).toBe(true, 'disc');
                expect(scatterPlot().vertexCount).toBe(3, 'disc, # of vertices');
                return plot({size: 10}, 'glyph');
            })
            .then(function() {
                var o = scatterPlot();
                expect(o.discActive).toBe(false, 'glyph');
                expect(o.vertexCount).toBeGreaterThan(3, 'glyph, # of vertices');
            })
            .then(done, done.fail);
        });

        it('@gl should switch between disc and glyph on relayout', function(done) {
            plot({size: 10}, 'disc')
            .then(function() {
                expect(scatterPlot().discActive).toBe(true);
                return Plotly.relayout(gd, 'scene.markerrender', 'glyph');
            })
            .then(function() {
                expect(scatterPlot().discActive).toBe(false);
                return Plotly.relayout(gd, 'scene.markerrender', 'auto');
            })
            .then(function() {
                expect(scatterPlot().discActive).toBe(true);
            })
            .then(done, done.fail);
        });

        it('@gl should fall back to glyphs, with a reason, where a disc cannot draw the marker', function(done) {
            plot({size: 10, symbol: 'square'}, 'disc')
            .then(function() {
                expect(scatterPlot().discActive).toBe(false, 'square');
                expect(scatterPlot().discBlocker).toBe('symbol is not circle or circle-open', 'square');
                return plot({size: 10}, 'disc', {projection: {z: {show: true}}});
            })
            .then(function() {
                expect(scatterPlot().discActive).toBe(false, 'projection');
                expect(scatterPlot().discBlocker).toBe('axes projection', 'projection');
                return plot({size: 5000}, 'disc');
            })
            .then(function() {
                expect(scatterPlot().discActive).toBe(false, 'oversize');
                expect(scatterPlot().discBlocker).toMatch(/exceeds point size cap/, 'oversize');
            })
            .then(done, done.fail);
        });

        it('@gl should draw circle-open and marker.line as discs', function(done) {
            plot({size: 10, symbol: 'circle-open'}, 'disc')
            .then(function() {
                expect(scatterPlot().discActive).toBe(true, 'circle-open');
                return plot({size: 10, line: {width: 2, color: 'black'}}, 'disc');
            })
            .then(function() {
                expect(scatterPlot().discActive).toBe(true, 'marker.line');
                expect(scatterPlot().vertexCount).toBe(3, 'marker.line, # of vertices');
            })
            .then(done, done.fail);
        });

        it('@gl should draw marker.line.width as requested, not clamped to the GL line width range', function(done) {
            plot({size: 40, color: 'red', line: {color: 'cyan', width: 6}}, 'disc')
            .then(function() {
                var o = scatterPlot();
                expect(o.discActive).toBe(true);
                expect(o._discLineHalf(2)).toBe(6);
                expect(o._discLineHalf(1)).toBe(3);
                return Plotly.restyle(gd, 'marker.line.width', 0);
            })
            .then(function() {
                expect(scatterPlot()._discLineHalf(2)).toBe(0);
            })
            .then(done, done.fail);
        });

        it('@gl should keep a transparent fill with an opaque outline in the opaque pass', function(done) {
            plot({size: 40, color: 'rgba(0,0,0,0)', line: {color: 'cyan', width: 2}}, 'disc')
            .then(function() {
                expect(scatterPlot().discActive).toBe(true);
                expect(scatterPlot().hasAlpha).toBe(false, 'ring');
                return Plotly.restyle(gd, 'marker.line.width', 0);
            })
            .then(function() {
                expect(scatterPlot().hasAlpha).toBe(true, 'no outline');
                return Plotly.restyle(gd, {'marker.color': 'rgba(255,0,0,0.5)', 'marker.line.width': 2});
            })
            .then(function() {
                expect(scatterPlot().hasAlpha).toBe(true, 'half transparent fill');
            })
            .then(done, done.fail);
        });

        ['disc', 'glyph'].forEach(function(markerrender) {
            it('@gl should pick the original point number past a missing point with markerrender ' + markerrender, function(done) {
                var hover;

                Plotly.newPlot(gd, [{
                    type: 'scatter3d',
                    mode: 'markers',
                    x: [null, 0],
                    y: [0, 0],
                    z: [0, 0],
                    marker: {size: 20}
                }], {
                    width: 400,
                    height: 400,
                    margin: {l: 0, r: 0, t: 0, b: 0},
                    scene: {
                        markerrender: markerrender,
                        xaxis: {range: [-1, 1]},
                        yaxis: {range: [-1, 1]},
                        zaxis: {range: [-1, 1]},
                        camera: {projection: {type: 'orthographic'}}
                    }
                })
                .then(delay(20))
                .then(function() {
                    gd.on('plotly_hover', function(eventData) { hover = eventData.points[0]; });
                    mouseEvent('mouseover', 0, 0);
                    mouseEvent('mouseover', 200, 200);
                })
                .then(delay(100))
                .then(function() {
                    expect(hover).toBeDefined('hover fired');
                    expect(hover.pointNumber).toBe(1, 'point number');
                })
                .then(done, done.fail);
            });
        });
    });
});
