var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');

var ScatterGl = require('../../../src/traces/scattergl');
var ScatterGlHelpers = require('../../../src/traces/scattergl/helpers');
var TOO_MANY_POINTS = require('../../../src/traces/scattergl/constants').TOO_MANY_POINTS;

var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');
var failTest = require('../assets/fail_test');
var delay = require('../assets/delay');
var readPixel = require('../assets/read_pixel');
var checkTextTemplate = require('../assets/check_texttemplate');

describe('scattergl marker symbol variants', function() {
    var symbolCases = [
        {symbols: ['circle', 0, '0'], isOpen: false, isDot: false},
        {symbols: ['circle-open', 100, '100'], isOpen: true, isDot: false},
        {symbols: ['circle-dot', 200, '200'], isOpen: false, isDot: true},
        {symbols: ['circle-open-dot', 300, '300'], isOpen: true, isDot: true}
    ];

    it('should detect open symbol variants', function() {
        symbolCases.forEach(function(symbolCase) {
            symbolCase.symbols.forEach(function(symbol) {
                expect(ScatterGlHelpers.isOpenSymbol(symbol)).toBe(
                    symbolCase.isOpen,
                    'symbol: ' + JSON.stringify(symbol)
                );
            });
        });
    });

    it('should detect dot symbol variants', function() {
        symbolCases.forEach(function(symbolCase) {
            symbolCase.symbols.forEach(function(symbol) {
                expect(ScatterGlHelpers.isDotSymbol(symbol)).toBe(
                    symbolCase.isDot,
                    'symbol: ' + JSON.stringify(symbol)
                );
            });
        });
    });
});

describe('end-to-end scattergl tests', function() {
    var gd;

    beforeEach(function() {
        gd = createGraphDiv();
    });

    afterEach(function(done) {
        Plotly.purge(gd);
        destroyGraphDiv();
        setTimeout(done, 500);
    });

    it('@gl should create a plot with text labels', function(done) {
        Plotly.react(gd, [{
            type: 'scattergl',
            mode: 'text+lines',
            x: [1, 2, 3, 4, 5, 6, 7],
            y: [2, 3, 4, 5, 6, 7, 8],
            text: 'Test'
        }]).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(1);
        }).then(done, done.fail);
    });

    it('@gl should update a plot with text labels', function(done) {
        Plotly.react(gd, [{
            type: 'scattergl',
            mode: 'text+lines',
            x: [1, 2, 3, 4, 5, 6, 7],
            y: [2, 3, 4, 5, 6, 7, 8],
            text: 'Test'
        }]).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(1);

            // add plots
            return Plotly.react(gd, [
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [2, 3, 4, 5, 6, 7, 8],
                    text: 'Test'
                },
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [3, 4, 5, 6, 7, 8, 9],
                    text: 'Test 2'
                },
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [4, 5, 6, 7, 8, 9, 10],
                    text: 'Test 3'
                }
            ]);
        }).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(3);

            // remove plots
            return Plotly.react(gd, [
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [2, 3, 4, 5, 6, 7, 8],
                    text: 'Test'
                },
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [3, 4, 5, 6, 7, 8, 9],
                    text: 'Test 2'
                }
            ]);
        }).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(2);
        }).then(done, done.fail);
    });

    ['text', 'texttemplate'].forEach(function(attr) {
        it('@gl should handle a plot with less ' + attr + ' labels than data points', function(done) {
            expect(function() {
                var mock = {
                    type: 'scattergl',
                    mode: 'markers+text',
                    x: [3, 2, 1, 0],
                    y: [0, 1, 4, 9],
                    textposition: 'top center'
                };
                mock[attr] = ['1', '2', '3'];
                Plotly.newPlot(gd, [mock])
                .then(function() {
                    expect(mock[attr].length).toBe(3);
                })
                .catch(failTest);
            }).not.toThrow();
            done();
        });
    });

    it('@gl should be able to toggle visibility', function(done) {
        var mock = require('../../image/mocks/gl2d_10.json');
        var _mock = Lib.extendDeep({}, mock);
        _mock.data[0].line.width = 5;

        function assertDrawCall(msg, exp) {
            var draw = gd._fullLayout._plots.xy._scene.scatter2d.draw;
            expect(draw).toHaveBeenCalledTimes(exp, msg);
            draw.calls.reset();
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(30))
        .then(function() {
            spyOn(gd._fullLayout._plots.xy._scene.scatter2d, 'draw');
            return Plotly.restyle(gd, 'visible', 'legendonly');
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).toBe(0);
            assertDrawCall('legendonly', 0);

            return Plotly.restyle(gd, 'visible', true);
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).not.toBe(0);
            assertDrawCall('back to visible', 1);

            return Plotly.restyle(gd, 'visible', false);
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).toBe(0);
            assertDrawCall('visible false', 0);

            return Plotly.restyle(gd, 'visible', true);
        })
        .then(function() {
            assertDrawCall('back up', 1);
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).not.toBe(0);
        })
        .then(done, done.fail);
    });

    it('@gl should be able to toggle trace with different modes', function(done) {
        Plotly.newPlot(gd, [{
            // a trace with all regl2d objects
            type: 'scattergl',
            mode: 'lines+markers+text',
            y: [1, 2, 1],
            text: ['a', 'b', 'c'],
            error_x: {value: 10},
            error_y: {value: 10},
            fill: 'tozeroy'
        }, {
            type: 'scattergl',
            mode: 'markers',
            y: [0, 1, -1]
        }])
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            spyOn(scene.fill2d, 'draw');
            spyOn(scene.line2d, 'draw');
            spyOn(scene.error2d, 'draw');
            spyOn(scene.scatter2d, 'draw');
            spyOn(scene.glText[0], 'render');

            return Plotly.restyle(gd, 'visible', 'legendonly', [0]);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            expect(scene.fill2d.draw).toHaveBeenCalledTimes(0);
            expect(scene.line2d.draw).toHaveBeenCalledTimes(0);
            expect(scene.error2d.draw).toHaveBeenCalledTimes(0);
            expect(scene.glText[0].render).toHaveBeenCalledTimes(0);
            expect(scene.scatter2d.draw).toHaveBeenCalledTimes(1);

            return Plotly.restyle(gd, 'visible', true, [0]);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            expect(scene.fill2d.draw).toHaveBeenCalledTimes(1);
            expect(scene.line2d.draw).toHaveBeenCalledTimes(1);
            expect(scene.error2d.draw).toHaveBeenCalledTimes(2, 'twice for x AND y');
            expect(scene.glText[0].render).toHaveBeenCalledTimes(1);
            expect(scene.scatter2d.draw).toHaveBeenCalledTimes(3, 'both traces have markers');
        })
        .then(done, done.fail);
    });

    it('@gl should clear error bars when toggling traces with mixed error bars', function(done) {
        function assertNoStaleErrorGroups(scene, msg) {
            scene.error2d.groups.forEach(function(group, i) {
                var hasSceneOptions = i < scene.count ?
                    scene.errorXOptions[i] :
                    scene.errorYOptions[i - scene.count];

                if(!hasSceneOptions && group) {
                    expect(group.count).toBe(0, msg + ': group ' + i);
                }
            });
        }

        function assertVisibleErrorBars(msg, exp) {
            var scene = gd._fullLayout._plots.xy._scene;
            var countSceneErrorYOptions = scene.errorYOptions.filter(function(opts) { return opts; }).length;
            var countDrawableErrorGroups = scene.error2d.groups.filter(function(group) { return group && group.count; }).length;

            expect(countSceneErrorYOptions).toBe(exp, msg + ' scene options');
            expect(countDrawableErrorGroups).toBe(exp, msg + ' renderer groups');
            assertNoStaleErrorGroups(scene, msg);
        }

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'lines',
            name: 'no error 1',
            x: [0, 1, 2],
            y: [0, 1, 0]
        }, {
            type: 'scattergl',
            mode: 'lines',
            name: 'my',
            x: [0, 1, 2],
            y: [1, 2, 1],
            error_y: {value: 0.2}
        }, {
            type: 'scattergl',
            mode: 'lines',
            name: 'no error 2',
            x: [0, 1, 2],
            y: [2, 3, 2]
        }, {
            type: 'scattergl',
            mode: 'lines',
            name: 'mz',
            x: [0, 1, 2],
            y: [3, 4, 3],
            error_y: {value: 0.2}
        }])
        .then(function() {
            assertVisibleErrorBars('base', 2);

            return Plotly.restyle(gd, 'visible', 'legendonly', [3]);
        })
        .then(function() {
            assertVisibleErrorBars('after hiding last error trace', 1);

            return Plotly.restyle(gd, 'visible', true, [3]);
        })
        .then(function() {
            assertVisibleErrorBars('after showing last error trace', 2);

            return Plotly.restyle(gd, 'visible', 'legendonly', [1]);
        })
        .then(function() {
            assertVisibleErrorBars('after hiding first error trace', 1);
        })
        .then(done, done.fail);
    });

    it('@gl should change plot type with incomplete data', function(done) {
        Plotly.newPlot(gd, [{}])
        .then(function() {
            expect(function() {
                return Plotly.restyle(gd, {type: 'scattergl', x: [[1]]}, 0);
            }).not.toThrow();
        })
        .then(function() {
            expect(function() {
                return Plotly.restyle(gd, {y: [[1]]}, 0);
            }).not.toThrow();
        })
        .then(done, done.fail);
    });

    it('@gl should restyle opacity', function(done) {
        // #2299
        spyOn(ScatterGl, 'calc').and.callThrough();

        var dat = [{
            x: [1, 2, 3],
            y: [1, 2, 3],
            type: 'scattergl',
            mode: 'markers'
        }];

        Plotly.newPlot(gd, dat, {width: 500, height: 500})
        .then(function() {
            expect(ScatterGl.calc).toHaveBeenCalledTimes(1);

            return Plotly.restyle(gd, {opacity: 0.1});
        })
        .then(function() {
            expect(ScatterGl.calc).toHaveBeenCalledTimes(2);
        })
        .then(done, done.fail);
    });

    it('@gl should update selected points', function(done) {
        // #2298
        var dat = [{
            x: [1],
            y: [1],
            type: 'scattergl',
            mode: 'markers',
            selectedpoints: [0]
        }];

        Plotly.newPlot(gd, dat, {
            width: 500,
            height: 500,
            dragmode: 'select'
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;

            expect(scene.count).toBe(1);
            expect(scene.selectBatch).toEqual([[0]]);
            expect(scene.unselectBatch).toEqual([[]]);
            spyOn(scene.scatter2d, 'draw');

            var trace = {
                x: [2],
                y: [1],
                text: ['a'],
                type: 'scattergl',
                mode: 'markers+text',
                marker: {color: 'red'}
            };

            return Plotly.addTraces(gd, trace);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;

            expect(scene.count).toBe(2);
            expect(scene.selectBatch).toEqual([[0], []]);
            expect(scene.unselectBatch).toEqual([[], []]);
            expect(scene.markerOptions.length).toBe(2);
            expect(scene.markerOptions[1].color).toEqual(new Uint8Array([255, 0, 0, 255]));
            expect(scene.textOptions.length).toBe(2);
            expect(scene.textOptions[1].color).toEqual('rgb(68, 68, 68)');
            expect(scene.scatter2d.draw).toHaveBeenCalled();

            return Plotly.restyle(gd, 'selectedpoints', null);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'clearing under dragmode select';

            expect(scene.selectBatch).toEqual([[], []], msg);
            expect(scene.unselectBatch).toEqual([[], []], msg);

            // scattergl uses different pathways for select/lasso & zoom/pan
            return Plotly.relayout(gd, 'dragmode', 'pan');
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'cleared under dragmode pan';

            expect(scene.selectBatch).toEqual([[], []], msg);
            expect(scene.unselectBatch).toEqual([[], []], msg);

            return Plotly.restyle(gd, 'selectedpoints', [[1, 2], [0]]);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'selecting via API under dragmode pan';

            expect(scene.selectBatch).toEqual([[1, 2], [0]], msg);
            expect(scene.unselectBatch).toEqual([[0], []], msg);

            return Plotly.restyle(gd, 'selectedpoints', null);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'clearing under dragmode pan';

            expect(scene.selectBatch).toEqual([[], []], msg);
            expect(scene.unselectBatch).toEqual([[], []], msg);
        })
        .then(done, done.fail);
    });

    it('@gl should remove fill2d', function(done) {
        var mock = require('../../image/mocks/gl2d_axes_labels2.json');

        Plotly.newPlot(gd, mock.data, mock.layout)
        .then(delay(1000))
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 200, 160)[0]).not.toBe(0);

            return Plotly.restyle(gd, {fill: 'none'});
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 200, 160)[0]).toBe(0);
        })
        .then(done, done.fail);
    });

    it('@gl should convert modern CSS colors for lines, fill, error bars and text', (done) => {
        const orange = 'oklch(0.7 0.15 30)';
        const brown = 'lab(50% 40 59)';
        const orangeRgb = 'rgb(237, 118, 101)';
        const brownRgb = 'rgb(191, 87, 2)';

        Plotly.newPlot(gd, [
            {
                type: 'scattergl',
                mode: 'lines+text',
                x: [1, 2],
                y: [1, 2],
                text: ['a', 'b'],
                line: { color: orange },
                fill: 'tozeroy',
                fillcolor: brown,
                textfont: { color: [orange, brown] },
                error_x: { array: [0.1, 0.1] },
                error_y: { array: [0.1, 0.1], color: orange }
            }
        ])
            .then(() => {
                const scene = gd._fullLayout._plots.xy._scene;

                expect(scene.lineOptions[0].color).toBe(orangeRgb, 'line.color');
                expect(scene.fillOptions[0].fill).toBe(brownRgb, 'fillcolor');
                expect(scene.errorXOptions[0].color).toBe(orangeRgb, 'error_x.color with copy_ystyle');
                expect(scene.errorYOptions[0].color).toBe(orangeRgb, 'error_y.color');
                expect(scene.textOptions[0].color).toEqual([orangeRgb, brownRgb], 'textfont.color');

                return Plotly.restyle(gd, 'error_x.color', brown);
            })
            .then(() => {
                const scene = gd._fullLayout._plots.xy._scene;

                expect(scene.errorXOptions[0].color).toBe(brownRgb, 'error_x.color');
            })
            .then(done, done.fail);
    });

    it('@gl should be able to draw more than 4096 colors', function(done) {
        var x = [];
        var color = [];
        var N = 1e5;
        var w = 500;
        var h = 500;

        Lib.seedPseudoRandom();

        for(var i = 0; i < N; i++) {
            x.push(i);
            color.push(Lib.pseudoRandom());
        }

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'markers',
            x: x,
            y: color,
            marker: {
                color: color,
                colorscale: [
                    [0, 'rgb(255, 0, 0)'],
                    [0.5, 'rgb(0, 255, 0)'],
                    [1.0, 'rgb(0, 0, 255)']
                ]
            }
        }], {
            width: w,
            height: h,
            margin: {l: 0, t: 0, b: 0, r: 0}
        })
        .then(function() {
            var total = readPixel(gd.querySelector('.gl-canvas-context'), 0, 0, w, h)
                .reduce(function(acc, v) { return acc + v; }, 0);

            // the total value was 3777134 before PR
            // https://github.com/plotly/plotly.js/pull/2377
            // and 105545275 after.
            expect(total).toBeGreaterThan(4e6);
        })
        .then(done, done.fail);
    });

    it('@gl should work with typed array', function(done) {
        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'markers',
            x: new Float32Array([1, 2, 3]),
            y: new Float32Array([1, 2, 1]),
            marker: {
                size: 20,
                colorscale: [[0, 'gray'], [1, 'red']],
                cmin: 0,
                cmax: 1,
                showscale: true,
                color: new Float32Array([0, 0.5, 1.0])
            }
        }])
        .then(function() {
            var opts = gd.calcdata[0][0].t._scene.markerOptions[0];

            expect(opts.colors).toBeCloseTo2DArray([
                [0.5, 0.5, 0.5, 1],
                [0.75, 0.25, 0.25, 1],
                [1, 0, 0, 1]
            ]);

            // calc passes Float32Array x and y of a markers-only trace without a copy
            expect(opts.positions.x).toBe(gd._fullData[0].x);
            expect(opts.positions.y).toBe(gd._fullData[0].y);
            expect(opts.positions.count).toBe(3);
        })
        .then(done, done.fail);
    });

    it('@gl should not cause infinite loops when coordinate arrays start/end with NaN', function(done) {
        function _assertPositions(msg, cont, exp) {
            var pos = gd._fullLayout._plots.xy._scene[cont]
                .map(function(opt) { return opt.positions; });
            expect(pos).toBeCloseTo2DArray(exp, 2, msg);
        }

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'lines',
            x: [1, 2, 3],
            y: [null, null, null]
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [1, 2, 3],
            y: [1, 2, null]
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [null, 2, 3],
            y: [1, 2, 3]
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [null, null, null],
            y: [1, 2, 3]
        }, {
        }])
        .then(function() {
            _assertPositions('base', 'lineOptions', [
                [],
                [1, 1, 2, 2],
                [2, 2, 3, 3],
                []
            ]);

            return Plotly.restyle(gd, 'fill', 'tozerox');
        })
        .then(function() {
            _assertPositions('tozerox', 'lineOptions', [
                [],
                [1, 1, 2, 2],
                [2, 2, 3, 3],
                []
            ]);
            _assertPositions('tozerox', 'fillOptions', [
                [0, undefined, 0, undefined],
                [0, 1, 1, 1, 2, 2, 0, 2],
                [0, 2, 2, 2, 3, 3, 0, 3],
                [0, undefined, 0, undefined]
            ]);

            return Plotly.restyle(gd, 'fill', 'tozeroy');
        })
        .then(function() {
            _assertPositions('tozeroy', 'lineOptions', [
                [],
                [1, 1, 2, 2],
                [2, 2, 3, 3],
                []
            ]);
            _assertPositions('tozeroy', 'fillOptions', [
                [undefined, 0, undefined, 0],
                [1, 0, 1, 1, 2, 2, 2, 0],
                [2, 0, 2, 2, 3, 3, 3, 0],
                [undefined, 0, undefined, 0]
            ]);
        })
        .then(done, done.fail);
    });

    it('@gl should reset the sanp to length after react and not to TOO_MANY_POINTS constant', function(done) {
        Lib.seedPseudoRandom();

        function fig(num) {
            var x = [];
            var y = [];
            for(var i = 0; i < num; i++) {
                x.push(Lib.pseudoRandom());
                y.push(Lib.pseudoRandom());
            }

            return {
                data: [{
                    x: x, y: y,
                    mode: 'lines+markers',
                    type: 'scattergl',
                    marker: {
                        size: 20,
                        color: 'rgba(0,0,255,0.5)'
                    }
                }]
            };
        }

        var getSnap = function() {
            return gd._fullLayout._plots.xy._scene.markerOptions[0].snap;
        };

        Plotly.newPlot(gd, fig(TOO_MANY_POINTS))
        .then(function() {
            expect(getSnap()).toEqual(TOO_MANY_POINTS);

            return Plotly.react(gd, fig(20));
        })
        .then(function() {
            expect(getSnap()).toEqual(20);

            return Plotly.react(gd, fig(TOO_MANY_POINTS + 1));
        })
        .then(function() {
            expect(getSnap()).toEqual(TOO_MANY_POINTS + 1);
        }).then(done, done.fail);
    });

    it('@gl should not throw when plot is called with a subset of scattergl calcdata', function (done) {
        var layout = {
            width: 300,
            height: 300,
            margin: { l: 0, r: 0, t: 0, b: 0 }
        };
        var config = { plotGlPixelRatio: 1 };

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'lines',
            x: [0, 1],
            y: [0, 1],
            line: { width: 10 }
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [0, 1],
            y: [1, 0],
            line: { width: 10 }
        }], layout, config)
            .then(function () {
                var subplot = gd._fullLayout._plots.xy;
                expect(subplot._scene.count).toBeGreaterThan(1);

                expect(function () {
                    ScatterGl.plot(gd, subplot, [gd.calcdata[1]]);
                }).not.toThrow();
            })
            .then(done, done.fail);
    });


    it('@gl should not throw when animating frames redraw=true', function (done) {
        var layout = {
            width: 400,
            height: 300,
            margin: { l: 0, r: 0, t: 0, b: 0 },
            xaxis: { range: [0, 30] },
            yaxis: { range: [0, 900] }
        };
        var config = { plotGlPixelRatio: 1 };

        function makeXY(n) {
            var x = [];
            var y = [];
            for (var i = 0; i < n; i++) {
                x.push(i);
                y.push(i * i);
            }
            return { x: x, y: y };
        }

        var xy0 = makeXY(0);
        var xy10 = makeXY(10);

        var data = [{
            type: 'scattergl',
            mode: 'markers',
            marker: { size: 5 },
            x: xy10.x,
            y: xy10.y
        }];

        var frames = [{
            name: '0',
            data: [{ x: xy0.x, y: xy0.y }]
        }, {
            name: '10',
            data: [{ x: xy10.x, y: xy10.y }]
        }];

        Plotly.newPlot(gd, data, layout, config)
            .then(function () {
                return Plotly.addFrames(gd, frames);
            })
            .then(function () {
                return Plotly.animate(gd, ['10'], {
                    mode: 'immediate',
                    frame: { duration: 0, redraw: true },
                    transition: { duration: 0 }
                });
            })
            .catch(failTest)
            .then(done);
    });

    it('@gl should draw into the plot area that domainpad leaves, not the whole domain', (done) => {
        const pixelRatio = 2;

        Plotly.newPlot(gd, [{type: 'scattergl', x: [1, 2, 3], y: [1, 3, 2]}], {
            width: 500,
            height: 400,
            margin: {l: 50, r: 50, t: 50, b: 50},
            xaxis: {domainpad: {left: 30, right: 10}},
            yaxis: {domainpad: {top: 40, bottom: 20}}
        }, {plotGlPixelRatio: pixelRatio})
        .then(() => {
            const fullLayout = gd._fullLayout;
            const xa = fullLayout.xaxis;
            const ya = fullLayout.yaxis;

            const viewport = fullLayout._plots.xy._scene.scatter2d.groups[0].viewport;
            expect(viewport.x).toBeCloseTo(xa._offset * pixelRatio, 3, 'x');
            expect(viewport.y).toBeCloseTo((fullLayout.height - ya._offset - ya._length) * pixelRatio, 3, 'y');
            expect(viewport.width).toBeCloseTo(xa._length * pixelRatio, 3, 'width');
            expect(viewport.height).toBeCloseTo(ya._length * pixelRatio, 3, 'height');

            // the viewport starts 30px in from the left margin and 20px up from the bottom margin
            expect(viewport.x).toBeCloseTo((50 + 30) * pixelRatio, 3, 'left padding');
            expect(viewport.y).toBeCloseTo((50 + 20) * pixelRatio, 3, 'bottom padding');
        })
        .then(done, done.fail);
    });
});

describe('Test scattergl autorange:', function() {
    describe('should return the same value as SVG scatter for ~small~ data', function() {
        var gd;

        beforeEach(function() {
            jasmine.DEFAULT_TIMEOUT_INTERVAL = 10000;
            gd = createGraphDiv();
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        var specs = [
            {name: 'lines+markers', fig: require('../../image/mocks/gl2d_10.json')},
            {name: 'bubbles', fig: require('../../image/mocks/gl2d_12.json')},
            {name: 'line on log axes', fig: require('../../image/mocks/gl2d_14.json')},
            {name: 'fill to zero', fig: require('../../image/mocks/gl2d_axes_labels2.json')},
            {name: 'annotations', fig: require('../../image/mocks/gl2d_annotations.json')}
        ];

        specs.forEach(function(s) {
            it('@gl - case ' + s.name, function(done) {
                var glRangeX;
                var glRangeY;

                // ensure the mocks have auto-range turned on
                var glFig = Lib.extendDeep({}, s.fig);
                Lib.extendDeep(glFig.layout, {xaxis: {autorange: true}});
                Lib.extendDeep(glFig.layout, {yaxis: {autorange: true}});

                var svgFig = Lib.extendDeep({}, glFig);
                svgFig.data.forEach(function(t) { t.type = 'scatter'; });

                Plotly.newPlot(gd, glFig).then(function() {
                    glRangeX = gd._fullLayout.xaxis.range;
                    glRangeY = gd._fullLayout.yaxis.range;
                })
                .then(function() {
                    return Plotly.newPlot(gd, svgFig);
                })
                .then(function() {
                    expect(gd._fullLayout.xaxis.range).toBeCloseToArray(glRangeX, 'x range');
                    expect(gd._fullLayout.yaxis.range).toBeCloseToArray(glRangeY, 'y range');
                })
                .then(done, done.fail);
            });
        });
    });

    describe('should return the approximative values for ~big~ data', function() {
        var gd;

        beforeEach(function() {
            jasmine.DEFAULT_TIMEOUT_INTERVAL = 10000;
            gd = createGraphDiv();
            // to avoid expansive draw calls (which could be problematic on CI)
            spyOn(ScatterGl, 'plot').and.callFake(function(gd) {
                gd._fullLayout._plots.xy._scene.scatter2d = {draw: function() {}};
                gd._fullLayout._plots.xy._scene.line2d = {draw: function() {}};
            });
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        // threshold for 'fast' axis expansion routine
        var N = 1e5;
        var x = new Array(N);
        var y = new Array(N);
        var ms = new Array(N);

        Lib.seedPseudoRandom();

        for(var i = 0; i < N; i++) {
            x[i] = Lib.pseudoRandom();
            y[i] = Lib.pseudoRandom();
            ms[i] = 10 * Lib.pseudoRandom() + 20;
        }

        it('@gl - case scalar marker.size', function(done) {
            Plotly.newPlot(gd, [{
                type: 'scattergl',
                mode: 'markers',
                x: x,
                y: y,
                marker: {size: 10}
            }])
            .then(function() {
                expect(gd._fullLayout.xaxis.range).toBeCloseToArray([-0.079, 1.079], 2, 'x range');
                expect(gd._fullLayout.yaxis.range).toBeCloseToArray([-0.105, 1.105], 2, 'y range');
            })
            .then(done, done.fail);
        });

        it('@gl - case array marker.size', function(done) {
            Plotly.newPlot(gd, [{
                type: 'scattergl',
                mode: 'markers',
                x: x,
                y: y,
                marker: {size: ms}
            }])
            .then(function() {
                expect(gd._fullLayout.xaxis.range).toBeCloseToArray([-0.119, 1.119], 2, 'x range');
                expect(gd._fullLayout.yaxis.range).toBeCloseToArray([-0.199, 1.199], 2, 'y range');
            })
            .then(done, done.fail);
        });

        it('@gl - case mode:lines', function(done) {
            Plotly.newPlot(gd, [{
                type: 'scattergl',
                mode: 'lines',
                y: y,
            }])
            .then(function() {
                expect(gd._fullLayout.xaxis.range).toBeCloseToArray([0, N - 1], 2, 'x range');
                expect(gd._fullLayout.yaxis.range).toBeCloseToArray([-0.0555, 1.0555], 2, 'y range');
            })
            .then(done, done.fail);
        });
    });
});

describe('Test texttemplate for scattergl', function() {
    checkTextTemplate([{
        type: 'scattergl',
        mode: 'text+lines',
        x: [1, 2, 3, 4],
        y: [2, 3, 4, 5],
        text: ['A', 'B', 'C', 'D'],
    }], '@gl', [
        ['%{text}: %{x}, %{y}', ['A: 1, 2', 'B: 2, 3', 'C: 3, 4', 'D: 4, 5']],
        [['%{x}', '%{x}', '%{text}', '%{y}'], ['1', '2', 'C', '5']]
    ]);

    checkTextTemplate({
        data: [{
            type: 'scattergl',
            mode: 'text',
            x: ['a', 'b'],
            y: ['1000', '1200']
        }],
        layout: {
            xaxis: { tickprefix: '*', ticksuffix: '*' },
            yaxis: { tickprefix: '$', ticksuffix: ' !', tickformat: '.2f'}
        }
    }, '@gl', [
        ['%{x} is %{y}', ['*a* is $1000.00 !', '*b* is $1200.00 !']]
    ]);

    checkTextTemplate({
        data: [{
            type: 'scattergl',
            mode: 'text',
            y: ['1000', '1200']
        }],
        layout: {
            xaxis: { tickprefix: '*', ticksuffix: '*' },
            yaxis: { tickprefix: '$', ticksuffix: ' !', tickformat: '.2f'}
        }
    }, '@gl', [
        ['%{x} is %{y}', ['*0* is $1000.00 !', '*1* is $1200.00 !']]
    ]);
});

function f32(n, seed) {
    let a = new Float32Array(n);
    let s = seed;
    for (let i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

describe('scattergl Float32Array positions', () => {
    let gd;

    beforeEach(() => { gd = createGraphDiv(); });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function trace(x, y, extra) {
        let t = {type: 'scattergl', mode: 'markers', x: x, y: y};
        for (let k in extra) t[k] = extra[k];
        return t;
    }
    function stash(i) { return gd.calcdata[i][0].t; }
    function groups() { return gd._fullLayout._plots.xy._scene.scatter2d.groups; }

    function options(i) { return gd._fullLayout._plots.xy._scene.markerOptions[i]; }
    // The prototype of the contexts that regl gets. With virtual-webgl, it is not WebGLRenderingContext.prototype.
    let glProto;
    function contextPrototype() {
        if (!glProto) glProto = Object.getPrototypeOf(document.createElement('canvas').getContext('webgl'));
        return glProto;
    }
    // Record the byte length of each Float32Array that goes to the GPU
    function countUploads() {
        let uploads = [];
        let proto = contextPrototype();
        ['bufferData', 'bufferSubData'].forEach((name) => {
            let orig = proto[name];
            spyOn(proto, name).and.callFake(function () {
                let d = arguments[name === 'bufferData' ? 1 : 2];
                if (d instanceof Float32Array && d.byteLength) uploads.push(d.byteLength);
                return orig.apply(this, arguments);
            });
        });
        return uploads;
    }
    function pixels() {
        let canvas = gd.querySelector('.gl-canvas-context');
        let gl = canvas.getContext('webgl');
        let px = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
    }

    it('@gl gives Float32 x and y of a markers-only trace to regl-scatter2d as they are: no calc positions, lazy ids', (done) => {
        let x = f32(1000, 1);
        let y = f32(1000, 2);
        Plotly.newPlot(gd, [trace(x, y)])
        .then(() => {
            let t = stash(0);
            expect(t.positions).toBeUndefined();
            expect(options(0).positions.x).toBe(x);
            expect(options(0).positions.y).toBe(y);
            expect(options(0).positions.count).toBe(1000);
            expect(t.ids instanceof Uint32Array).toBe(true);
            expect(t.ids[999]).toBe(999);
            // The group reads x and y from GPU segments
            expect(groups()[0].xy.x).toBe(x);
            expect(groups()[0].xAttr.stride).toBe(4);
            expect(groups()[0].count).toBe(1000);
        })
        .then(done, done.fail);
    });

    it('@gl keeps plain positions for plain arrays, lines, and log axes', (done) => {
        let x = f32(100, 3);
        let y = f32(100, 4);
        Plotly.newPlot(gd, [
            trace(Array.from(x), Array.from(y)),
            trace(x, y, {mode: 'lines+markers'}),
            trace(x, y, {xaxis: 'x2'})
        ], {xaxis2: {type: 'log', overlaying: 'x'}})
        .then(() => {
            expect(Array.isArray(stash(0).positions)).toBe(true);
            expect(Array.isArray(stash(1).positions)).toBe(true);
            expect(Array.isArray(stash(2).positions)).toBe(true);
        })
        .then(done, done.fail);
    });

    it('@gl uploads chunks of one buffer once per axis, and nothing on a reorder, a restyle or new views of the same data', (done) => {
        let X = f32(1500, 5);
        let Y = f32(1500, 6);
        function chunks() {
            return [0, 500, 1000].map((a) => { return trace(X.subarray(a, a + 500), Y.subarray(a, a + 500)); });
        }
        let uploads = countUploads();
        Plotly.newPlot(gd, chunks())
        .then(() => {
            // 1,500 points of 4 bytes, for x and for y
            expect(uploads).toEqual([6000, 6000]);
            uploads.length = 0;
            return Plotly.moveTraces(gd, [0], [2]);
        })
        .then(() => {
            return Plotly.restyle(gd, {'marker.color': 'red'}, [1]);
        })
        .then(() => {
            return Plotly.restyle(gd, {visible: 'legendonly'}, [0]);
        })
        .then(() => {
            return Plotly.restyle(gd, {visible: true}, [0]);
        })
        .then(() => {
            // New views of the same bytes are the same data
            return Plotly.react(gd, chunks(), gd.layout);
        })
        .then(() => {
            return Plotly.relayout(gd, {'xaxis.range': [0, 0.5]});
        })
        .then(() => {
            expect(uploads).toEqual([]);
            // New data uploads only its own bytes
            return Plotly.restyle(gd, {x: [f32(500, 9)]}, [1]);
        })
        .then(() => {
            expect(uploads).toEqual([2000]);
        })
        .then(done, done.fail);
    });

    it('@gl a new datarevision uploads the same arrays again', (done) => {
        let x = f32(100, 10);
        let y = f32(100, 11);
        let uploads = countUploads();
        Plotly.newPlot(gd, [trace(x, y)], {datarevision: 1})
        .then(() => {
            uploads.length = 0;
            x[0] = 0.5;
            // Without a new datarevision, the same bytes are the same data
            return Plotly.react(gd, [trace(x.subarray(0), y)], {datarevision: 1});
        })
        .then(() => {
            expect(uploads).toEqual([]);
            return Plotly.react(gd, [trace(x, y)], {datarevision: 2});
        })
        .then(() => {
            expect(uploads).toEqual([400, 400]);
            expect(groups()[0].xy.rev).toBe(2);
        })
        .then(done, done.fail);
    });

    it('@gl draws a trace across segments in pieces with the same pixels, selection included', (done) => {
        let createScatter = require('regl-scatter2d');
        let segment = createScatter.xySegment;
        let x = f32(3000, 12);
        let y = f32(3000, 13);
        let sel = [];
        for (let i = 0; i < 3000; i += 7) sel.push(i);
        let layout = {width: 400, height: 300, xaxis: {range: [0, 1]}, yaxis: {range: [0, 1]}};
        let whole, wholeSel;
        Plotly.newPlot(gd, [trace(x, y)], layout)
        .then(() => {
            expect(groups()[0].pieces).toBe(null);
            whole = pixels();
            return Plotly.restyle(gd, {selectedpoints: [sel]});
        })
        .then(() => {
            wholeSel = pixels();
            Plotly.purge(gd);
            // A segment holds 1,024 points
            createScatter.xySegment = 4096;
            return Plotly.newPlot(gd, [trace(x, y)], layout);
        })
        .then(() => {
            expect(groups()[0].pieces.length).toBe(3);
            expect(pixels()).toEqual(whole);
            return Plotly.restyle(gd, {selectedpoints: [sel]});
        })
        .then(() => {
            expect(pixels()).toEqual(wholeSel);
        })
        .then(() => { createScatter.xySegment = segment; }, (e) => { createScatter.xySegment = segment; throw e; })
        .then(done, done.fail);
    });

    it('@gl autoranges as plain arrays do, and scans an array for its extremes once', (done) => {
        let x = f32(2000, 14);
        let y = f32(2000, 15);
        x[3] = NaN;
        let range;
        Plotly.newPlot(gd, [trace(Array.from(x), Array.from(y))])
        .then(() => {
            range = [gd._fullLayout.xaxis.range.slice(), gd._fullLayout.yaxis.range.slice()];
            return Plotly.react(gd, [trace(x, y)]);
        })
        .then(() => {
            expect([gd._fullLayout.xaxis.range, gd._fullLayout.yaxis.range]).toEqual(range);
            // A new datarevision makes calc read the changed value
            x[0] = 5;
            return Plotly.restyle(gd, {'marker.color': 'red'});
        })
        .then(() => {
            expect(gd._fullLayout.xaxis.range).toEqual(range[0]);
            return Plotly.react(gd, [trace(x, y)], {datarevision: 1});
        })
        .then(() => {
            expect(gd._fullLayout.xaxis.range[1]).toBeGreaterThan(5);
        })
        .then(done, done.fail);
    });

    it('@gl builds the hover tree of a big trace in calc only when there is hover, else on first read', (done) => {
        let n = 150000;
        let x = f32(n, 16);
        let y = f32(n, 17);
        function lazy(i) { return typeof Object.getOwnPropertyDescriptor(stash(i), 'tree').get === 'function'; }
        function hoverAt() {
            Plotly.Fx.hover(gd, {xval: x[777], yval: y[777]});
            return gd._hoverdata && gd._hoverdata[0].pointNumber;
        }
        let found;
        Plotly.newPlot(gd, [trace(x, y), trace(Array.from(x.subarray(0, 100000)), Array.from(y.subarray(0, 100000)))], {hovermode: 'closest'})
        .then(() => {
            // With hover, calc builds the tree
            expect(lazy(0)).toBe(false);
            expect(lazy(1)).toBe(false);
            expect(typeof stash(0).tree.range).toBe('function');
            found = hoverAt();
            expect(found).toBe(777);
            return Plotly.react(gd, [trace(x, y, {hoverinfo: 'skip'}), trace(x, y)], {hovermode: 'closest'});
        })
        .then(() => {
            expect(lazy(0)).toBe(true);
            expect(lazy(1)).toBe(false);
            Plotly.purge(gd);
            return Plotly.newPlot(gd, [trace(x, y), trace(Array.from(x.subarray(0, 100000)), Array.from(y.subarray(0, 100000)))], {hovermode: false});
        })
        .then(() => {
            expect(lazy(0)).toBe(true);
            expect(lazy(1)).toBe(true);
            // A relayout does not recalculate, so the first hover builds the tree
            return Plotly.relayout(gd, {hovermode: 'closest'});
        })
        .then(() => {
            expect(lazy(0)).toBe(true);
            expect(hoverAt()).toBe(found);
            expect(typeof stash(0).tree.range).toBe('function');
        })
        .then(done, done.fail);
    });

    it('@gl keeps the fract32 half for doubles a float32 cannot hold', (done) => {
        Plotly.newPlot(gd, [trace([1000.0000001, 1000.0000002], [1, 2])])
        .then(() => {
            expect(groups()[0].fractZero).toBe(false);
            return Plotly.restyle(gd, {x: [[1, 2]]});
        })
        .then(() => {
            expect(groups()[0].fractZero).toBe(true);
        })
        .then(done, done.fail);
    });
});

describe('regl-scatter2d positions as regl buffers (splom)', () => {
    let gd;

    beforeEach(() => { gd = createGraphDiv(); });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    it('@gl still draws a splom, whose positions are {x, y} with a regl buffer, offset and count', (done) => {
        Plotly.newPlot(gd, [{
            type: 'splom',
            dimensions: [{values: Array.from(f32(300, 31))}, {values: Array.from(f32(300, 32))}, {values: Array.from(f32(300, 33))}],
            marker: {color: 'rgb(255, 0, 0)', size: 6}
        }], {width: 400, height: 400})
        .then(() => {
            let canvas = gd.querySelector('.gl-canvas-context');
            let gl = canvas.getContext('webgl');
            let px = new Uint8Array(canvas.width * canvas.height * 4);
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
            let red = 0;
            for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] < 60 && px[i + 3] > 200) red++;
            expect(red).toBeGreaterThan(1000);
        })
        .then(done, done.fail);
    });
});

describe('regl-scatter2d {x, y} positions', () => {
    let createScatter = require('regl-scatter2d');
    let gd, regl, sc, uploads, segment;

    beforeEach((done) => {
        gd = createGraphDiv();
        segment = createScatter.xySegment;
        uploads = [];
        Plotly.newPlot(gd, [{type: 'scattergl', mode: 'markers', x: [0, 1], y: [0, 1]}]).then(() => {
            regl = gd._fullLayout._glcanvas.data()[0].regl;
            sc = createScatter(regl);
            // With virtual-webgl, the context of regl does not use WebGLRenderingContext.prototype
            let proto = Object.getPrototypeOf(regl._gl);
            ['bufferData', 'bufferSubData'].forEach((name) => {
                let orig = proto[name];
                spyOn(proto, name).and.callFake(function () {
                    let d = arguments[name === 'bufferData' ? 1 : 2];
                    if (d instanceof Float32Array && d.byteLength) uploads.push(d.byteLength);
                    return orig.apply(this, arguments);
                });
            });
        }).then(done, done.fail);
    });
    afterEach(() => {
        createScatter.xySegment = segment;
        sc.destroy();
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function opts(x, y, a, b, rev) {
        return {positions: {x: x.subarray(a, b), y: y.subarray(a, b), count: b - a, rev: rev}, size: 5, color: 'red'};
    }
    function sum() { return uploads.reduce((a, b) => { return a + b; }, 0); }

    it('@gl uploads the views of one buffer once per axis, and the same bytes never again', () => {
        let X = f32(1500, 21);
        let Y = f32(1500, 22);
        sc.update([opts(X, Y, 0, 500), opts(X, Y, 500, 1000)]);
        expect(uploads).toEqual([4000, 4000]);

        // New views of the same bytes, then the two groups in the other order
        uploads = [];
        sc.update([opts(X, Y, 0, 500), opts(X, Y, 500, 1000)]);
        sc.update([opts(X, Y, 500, 1000), opts(X, Y, 0, 500)]);
        sc.update([{color: 'blue'}, {size: 3}]);
        expect(uploads).toEqual([]);

        // A view of new bytes uploads the segment again
        sc.update([opts(X, Y, 500, 1000), opts(X, Y, 1000, 1500)]);
        expect(uploads).toEqual([6000, 6000]);

        // A new revision uploads the same arrays
        uploads = [];
        sc.update([opts(X, Y, 500, 1000, 2), opts(X, Y, 1000, 1500, 2)]);
        expect(sum()).toBe(8000);
    });

    it('@gl uploads by segment, never more than the segment size at once', () => {
        createScatter.xySegment = 1024;
        let X = f32(1000, 23);
        let Y = f32(1000, 24);
        sc.update([opts(X, Y, 0, 1000)]);
        // Each axis holds 4,000 bytes in segments of 1,024
        expect(uploads.length).toBe(8);
        expect(Math.max.apply(null, uploads)).toBe(1024);
        expect(sum()).toBe(8000);

        // A view inside the uploaded bytes uploads nothing, and the unused segments go away
        uploads = [];
        sc.update([opts(X, Y, 100, 300)]);
        sc.update([opts(X, Y, 0, 1000)]);
        expect(sum()).toBe(2 * (1024 + 928));
    });
});
