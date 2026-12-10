var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');

var d3SelectAll = require('../../strict-d3').selectAll;
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

var mouseEvent = require('../assets/mouse_event');
var delay = require('../assets/delay');

var customAssertions = require('../assets/custom_assertions');
var assertHoverLabelStyle = customAssertions.assertHoverLabelStyle;
var assertHoverLabelContent = customAssertions.assertHoverLabelContent;

var mock = require('../../image/mocks/gl3d_marker-arrays.json');
var mesh3dcoloringMock = require('../../image/mocks/gl3d_mesh3d_coloring.json');
var mesh3dcellIntensityMock = require('../../image/mocks/gl3d_mesh3d_cell-intensity.json');
var mesh3dbunnyMock = require('../../image/mocks/gl3d_bunny_cell-area.json');
var multipleScatter3dMock = require('../../image/mocks/gl3d_multiple-scatter3d-traces.json');

// lines, markers, text, error bars and surfaces each
// correspond to one glplot object
var mock2 = Lib.extendDeep({}, mock);
mock2.data[0].mode = 'lines+markers+text';
mock2.data[0].error_z = { value: 10 };
mock2.data[0].surfaceaxis = 2;
mock2.layout.showlegend = true;

var mock3 = require('../../image/mocks/gl3d_autocolorscale');
var mock4 = require('../../image/mocks/gl3d_transparent_same-depth.json');

describe('Test gl3d trace click/hover:', function() {
    var gd, ptData;

    beforeEach(function() {
        gd = createGraphDiv();
        ptData = {};
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 12000;
    });

    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function assertHoverText(xLabel, yLabel, zLabel, textLabel, traceName) {
        var content = [];
        if(xLabel) content.push(xLabel);
        if(yLabel) content.push(yLabel);
        if(zLabel) content.push(zLabel);
        if(textLabel) content.push(textLabel);
        assertHoverLabelContent({
            name: traceName,
            nums: content.join('\n')
        });
    }

    function assertEventData(x, y, z, curveNumber, pointNumber, extra) {
        expect(Object.keys(ptData)).toEqual(jasmine.arrayContaining([
            'x', 'y', 'z',
            'data', 'fullData', 'curveNumber', 'pointNumber',
            'bbox'
        ]), 'correct hover data fields');

        expect(ptData.x).toEqual(x, 'x val');
        expect(ptData.y).toEqual(y, 'y val');
        expect(ptData.z).toEqual(z, 'z val');
        expect(ptData.curveNumber).toEqual(curveNumber, 'curveNumber');
        expect(ptData.pointNumber).toEqual(pointNumber, 'pointNumber');

        expect(typeof ptData.bbox).toEqual('object');
        expect(typeof ptData.bbox.x0).toEqual('number');
        expect(typeof ptData.bbox.x1).toEqual('number');
        expect(typeof ptData.bbox.y0).toEqual('number');
        expect(typeof ptData.bbox.y1).toEqual('number');

        Object.keys(extra || {}).forEach(function(k) {
            expect(ptData[k]).toEqual(extra[k], k + ' val');
        });
    }

    it('@gl should display correct hover labels of the second point of the very first scatter3d trace', function(done) {
        var _mock = Lib.extendDeep({}, multipleScatter3dMock);

        function _hover() {
            mouseEvent('mouseover', 300, 200);
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_hover', function(eventData) {
                ptData = eventData.points[0];
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverLabelContent(
                {
                    nums: ['x: 0', 'y: 0', 'z: 0'].join('\n'),
                    name: 'trace 0'
                }
            );
        })
        .then(done, done.fail);
    });

    it('@gl should honor *hoverlabel.namelength*', function(done) {
        var _mock = Lib.extendDeep({}, multipleScatter3dMock);

        function _hover() {
            mouseEvent('mouseover', 300, 200);
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() { return Plotly.restyle(gd, 'hoverlabel.namelength', 3); })
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverLabelContent(
                {
                    nums: ['x: 0', 'y: 0', 'z: 0'].join('\n'),
                    name: 'tra'
                }
            );
        })
        .then(done, done.fail);
    });

    it('@gl should display correct hover labels and emit correct event data (scatter3d case)', function(done) {
        var _mock = Lib.extendDeep({}, mock2);

        function _hover() {
            mouseEvent('mouseover', 0, 0);
            mouseEvent('mouseover', 655, 221);
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_hover', function(eventData) {
                ptData = eventData.points[0];
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 100.75', 'y: −102.63', 'z: −102.63');
            assertEventData(100.75, -102.63, -102.63, 0, 0, {
                'marker.symbol': 'circle',
                'marker.size': 10,
                'marker.color': 'blue',
                'marker.line.color': 'black'
            });
            assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                bgcolor: 'rgb(0, 0, 255)',
                bordercolor: 'rgb(255, 255, 255)',
                fontSize: 13,
                fontFamily: 'Arial',
                fontColor: 'rgb(255, 255, 255)'
            }, 'initial');

            return Plotly.restyle(gd, {
                x: [['2016-01-11', '2016-01-12', '2017-01-01', '2017-02-01']]
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: Jan 11, 2016', 'y: −102.63', 'z: −102.63');

            return Plotly.restyle(gd, {
                x: [[new Date(2017, 2, 1), new Date(2017, 2, 2), new Date(2017, 2, 3), new Date(2017, 2, 4)]]
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: Mar 1, 2017', 'y: −102.63', 'z: −102.63');

            return Plotly.update(gd, {
                y: [['a', 'b', 'c', 'd']],
                z: [[10, 1e3, 1e5, 1e10]]
            }, {
                'scene.zaxis.type': 'log'
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: Mar 1, 2017', 'y: a', 'z: 10');

            return Plotly.relayout(gd, 'scene.xaxis.calendar', 'chinese');
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 二 4, 2017', 'y: a', 'z: 10');

            return Plotly.restyle(gd, 'text', [['A', 'B', 'C', 'D']]);
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 二 4, 2017', 'y: a', 'z: 10', 'A');

            return Plotly.restyle(gd, 'hovertext', [['Apple', 'Banana', 'Clementine', 'Dragon fruit']]);
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 二 4, 2017', 'y: a', 'z: 10', 'Apple');

            return Plotly.restyle(gd, {
                'hoverlabel.bgcolor': [['red', 'blue', 'green', 'yellow']],
                'hoverlabel.font.size': 20
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                bgcolor: 'rgb(255, 0, 0)',
                bordercolor: 'rgb(255, 255, 255)',
                fontSize: 20,
                fontFamily: 'Arial',
                fontColor: 'rgb(255, 255, 255)'
            }, 'restyled');

            return Plotly.relayout(gd, {
                'hoverlabel.bordercolor': 'yellow',
                'hoverlabel.font.color': 'cyan',
                'hoverlabel.font.family': 'Roboto'
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                bgcolor: 'rgb(255, 0, 0)',
                bordercolor: 'rgb(255, 255, 0)',
                fontSize: 20,
                fontFamily: 'Roboto',
                fontColor: 'rgb(0, 255, 255)'
            }, 'restyle #2');

            return Plotly.restyle(gd, 'hoverinfo', [[null, null, 'y', null]]);
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            var label = d3SelectAll('g.hovertext');

            expect(label.size()).toEqual(1);
            expect(label.select('text').text()).toEqual('x: 二 4, 2017y: az: 10Apple');

            return Plotly.restyle(gd, 'hoverinfo', [[null, null, 'dont+know', null]]);
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 二 4, 2017', 'y: a', 'z: 10', 'Apple');

            return Plotly.restyle(gd, 'hoverinfo', 'text');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'Apple');

            return Plotly.restyle(gd, 'hovertext', 'HEY');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'HEY');

            return Plotly.restyle(gd, 'hoverinfo', 'z');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, '10');

            return Plotly.restyle(gd, 'hovertemplate', 'THIS Y -- %{y}<extra></extra>');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'THIS Y -- a');
        })
        .then(done, done.fail);
    });

    it('@gl should display correct hover labels and emit correct event data (surface case with connectgaps enabled)', function(done) {
        var surfaceConnectgaps = require('../../image/mocks/gl3d_surface_connectgaps');
        var _mock = Lib.extendDeep({}, surfaceConnectgaps);

        function _hover() {
            mouseEvent('mouseover', 300, 200);
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_hover', function(eventData) {
                ptData = eventData.points[0];
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 0.2', 'y: 2', 'z: 1,001.25');
            assertEventData(0.2, 2, 1001.25, 0, [1, 2]);
            assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                bgcolor: 'rgb(68, 68, 68)',
                bordercolor: 'rgb(255, 255, 255)',
                fontSize: 13,
                fontFamily: 'Arial',
                fontColor: 'rgb(255, 255, 255)'
            }, 'initial');
        })
        .then(done, done.fail);
    });

    it('@gl should display correct hover labels and emit correct event data (surface case)', function(done) {
        var _mock = Lib.extendDeep({}, mock3);

        function _hover() {
            mouseEvent('mouseover', 605, 271);
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_hover', function(eventData) {
                ptData = eventData.points[0];
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 1', 'y: 2', 'z: 43', 'one two');
            assertEventData(1, 2, 43, 0, [1, 2]);
            assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                bgcolor: 'rgb(68, 68, 68)',
                bordercolor: 'rgb(255, 255, 255)',
                fontSize: 13,
                fontFamily: 'Arial',
                fontColor: 'rgb(255, 255, 255)'
            }, 'initial');

            return Plotly.restyle(gd, {
                hoverinfo: [[
                    ['all', 'all', 'all'],
                    ['all', 'all', 'y'],
                    ['all', 'all', 'all']
                ]],
                'hoverlabel.bgcolor': 'white',
                'hoverlabel.font.size': 9,
                'hoverlabel.font.color': [[
                    ['red', 'blue', 'green'],
                    ['pink', 'purple', 'cyan'],
                    ['black', 'orange', 'yellow']
                ]]
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertEventData(1, 2, 43, 0, [1, 2], {
                hoverinfo: 'y',
                'hoverlabel.font.color': 'cyan'
            });
            assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                bgcolor: 'rgb(255, 255, 255)',
                bordercolor: 'rgb(68, 68, 68)',
                fontSize: 9,
                fontFamily: 'Arial',
                fontColor: 'rgb(0, 255, 255)'
            }, 'restyle');

            var label = d3SelectAll('g.hovertext');

            expect(label.size()).toEqual(1);
            expect(label.select('text').text()).toEqual('2');

            return Plotly.restyle(gd, {
                'colorbar.tickvals': [[25]],
                'colorbar.ticktext': [['single tick!']]
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertEventData(1, 2, 43, 0, [1, 2], {
                hoverinfo: 'y',
                'hoverlabel.font.color': 'cyan',
                'colorbar.tickvals': undefined,
                'colorbar.ticktext': undefined
            });

            return Plotly.restyle(gd, 'hoverinfo', 'z');
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, '43');

            return Plotly.restyle(gd, 'hoverinfo', 'text');
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'one two');

            return Plotly.restyle(gd, 'text', 'yo!');
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'yo!');

            return Plotly.restyle(gd, 'hovertext', 'ONE TWO');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'ONE TWO');

            return Plotly.restyle(gd, 'hovertemplate', '!!! %{z} !!!<extra></extra>');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, '!!! 43 !!!');
        })
        .then(done, done.fail);
    });

    it('@gl should emit correct event data on click (scatter3d case)', function(done) {
        var _mock = Lib.extendDeep({}, mock2);

        // N.B. gl3d click events are 'mouseover' events
        // with button 1 pressed
        function _click() {
            mouseEvent('mouseover', 605, 271, {buttons: 1});
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_click', function(eventData) {
                ptData = eventData.points[0];
            });
        })
        .then(delay(20))
        .then(_click)
        .then(delay(20))
        .then(function() {
            assertEventData(140.72, -96.97, -96.97, 0, 2);
        })
        .then(done, done.fail);
    });

    it('@gl should display correct hover labels (mesh3d case)', function(done) {
        var x = [1, 1, 2, 3, 4, 2];
        var y = [2, 1, 3, 4, 5, 3];
        var z = [3, 7, 4, 5, 3.5, 2];
        var text = x.map(function(_, i) {
            return [
                'ts: ' + x[i],
                'hz: ' + y[i],
                'ftt:' + z[i]
            ].join('<br>');
        });

        function _hover() {
            mouseEvent('mouseover', 250, 250);
        }

        Plotly.newPlot(gd, [{
            type: 'mesh3d',
            x: x,
            y: y,
            z: z,
            text: text
        }], {
            width: 500,
            height: 500
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 3', 'y: 4', 'z: 5', 'ts: 3\nhz: 4\nftt:5');
        })
        .then(function() {
            return Plotly.restyle(gd, 'hoverinfo', 'x+y');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText('(3, 4)');
        })
        .then(function() {
            return Plotly.restyle(gd, 'hoverinfo', 'text');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText('ts: 3\nhz: 4\nftt:5');
        })
        .then(function() {
            return Plotly.restyle(gd, 'text', 'yo!');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'yo!');
        })
        .then(function() {
            return Plotly.restyle(gd, 'hovertext', [
                text.map(function(tx) { return tx + ' !!'; })
            ]);
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, 'ts: 3\nhz: 4\nftt:5 !!');
        })
        .then(function() {
            return Plotly.restyle(gd, 'hovertemplate', '%{x}-%{y}-%{z}<extra></extra>');
        })
        .then(delay(20))
        .then(function() {
            assertHoverText(null, null, null, '3-4-5');
        })
        .then(done, done.fail);
    });

    it('@gl should display correct face colors', function(done) {
        var fig = mesh3dcoloringMock;

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 200, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.6666667',
                'y: 0.3333333',
                'z: 1',
                'face color: #00F',
                'face color'
            );
        })
        .then(function() { mouseEvent('mouseover', 300, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 1',
                'y: 0.3333333',
                'z: 0.6666667',
                'face color: #0FF',
                'face color'
            );
        })
        .then(function() { mouseEvent('mouseover', 300, 300); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 1',
                'y: 0.6666667',
                'z: 0.3333333',
                'face color: #0FF',
                'face color'
            );
        })
        .then(function() { mouseEvent('mouseover', 200, 300); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.6666667',
                'y: 0',
                'z: 0.3333333',
                'face color: #F00',
                'face color'
            );
        })
        .then(done, done.fail);
    });

    it('@gl should display correct face intensities (uniform grid)', function(done) {
        var fig = mesh3dcellIntensityMock;

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 200, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.4666667',
                'y: 0.4333333',
                'z: 0.01583333',
                'cell intensity: 0.16',
                'trace 0'
            );
        })
        .then(function() { mouseEvent('mouseover', 200, 300); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.7666667',
                'y: 0.1333333',
                'z: −0.3305',
                'cell intensity: 3.04',
                'trace 0'
            );
        })
        .then(done, done.fail);
    });

    it('@gl should display correct face intensities (non-uniform grid)', function(done) {
        var fig = Lib.extendDeep({}, mesh3dbunnyMock);

        fig.layout.scene.camera.eye = {
            x: 0,
            y: 0.2,
            z: 0.05
        };

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 100); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.0112223',
                'y: −0.05352963',
                'z: 0.5941605',
                'cell intensity: 12',
                'trace 0'
            );
        })
        .then(done, done.fail);
    });

    it('@gl should display correct face intensities *alpha-hull* case', function(done) {
        var fig = {
            data: [{
                type: 'mesh3d',
                hovertemplate: 'x: %{x}<br>y: %{y}<br>z: %{z}<br>cell intensity: %{intensity}',
                intensitymode: 'cell',
                intensity: [1, 2, 3, 4, 5, 6],
                x: [0, 0.5, 1, 1, 1, 0.5, 0, 0],
                y: [0, 0, 0, 0.5, 1, 1, 1, 0.5],
                z: [0, 0, 0, 0, 0, 0, 0, 0],
                alphahull: true
            }],
            layout: {
                width: 600,
                height: 400,
                scene: {
                    camera: {
                        eye: {
                            x: 0.5,
                            y: 0.5,
                            z: 1
                        }
                    }
                }
            }
        };

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 450, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.1666667',
                'y: 0.8333333',
                'z: 0',
                'cell intensity: 5',
                'trace 0'
            );
        })
        .then(done, done.fail);
    });

    it('@gl should display correct face intensities *delaunay* case', function(done) {
        var fig = {
            data: [{
                type: 'mesh3d',
                hovertemplate: 'x: %{x}<br>y: %{y}<br>z: %{z}<br>cell intensity: %{intensity}',
                intensitymode: 'cell',
                intensity: [1, 2, 3, 4, 5, 6],
                x: [0, 0.5, 1, 1, 1, 0.5, 0, 0],
                y: [0, 0, 0, 0.5, 1, 1, 1, 0.5],
                z: [0, 0, 0, 0, 0, 0, 0, 0],
                delaunayaxis: 'z'
            }],
            layout: {
                width: 600,
                height: 400,
                scene: {
                    camera: {
                        eye: {
                            x: 0.5,
                            y: 0.5,
                            z: 1
                        }
                    }
                }
            }
        };

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 450, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0.1666667',
                'y: 0.8333333',
                'z: 0',
                'cell intensity: 5',
                'trace 0'
            );
        })
        .then(done, done.fail);
    });

    function scroll(target, amt) {
        return new Promise(function(resolve) {
            target.dispatchEvent(new WheelEvent('wheel', {deltaY: amt || 1, cancelable: true}));
            setTimeout(resolve, 0);
        });
    }

    var _scroll = function() {
        var sceneTarget = gd.querySelector('.svg-container .gl-container #scene canvas');
        return scroll(sceneTarget, -1);
    };

    it('@gl should pick correct points after orthographic scroll zoom - mesh3d case', function(done) {
        var fig = {
            data: [{
                x: [0, 1, 0, 1, 0, 1, 0, 1],
                y: [0, 0, 1, 1, 0, 0, 1, 1],
                z: [0, 0, 0, 0, 1, 1, 1, 1],
                i: [0, 3, 4, 7, 0, 6, 1, 7, 0, 5, 2, 7],
                j: [1, 2, 5, 6, 2, 4, 3, 5, 4, 1, 6, 3],
                k: [3, 0, 7, 4, 6, 0, 7, 1, 5, 0, 7, 2],
                vertexcolor: ['#000', '#00F', '#0F0', '#0FF', '#F00', '#F0F', '#FF0', '#FFF'],
                hovertemplate: 'x: %{x}<br>y: %{y}<br>z: %{z}<br>vertex color: %{vertexcolor}',
                flatshading: true,
                type: 'mesh3d',
                name: 'vertex color'
            }],
            layout: {
                width: 600,
                height: 400,
                scene: {
                    camera: {
                        projection: { type: 'orthographic' },
                        eye: { x: 1, y: 1, z: 1 }
                    }
                }
            },
            config: {
                scrollZoom: 'gl3d'
            }
        };

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 1',
                'y: 1',
                'z: 1',
                'vertex color: #FFF',
                'vertex color'
            );
        })
        .then(_scroll)
        .then(_scroll)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 100); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0',
                'y: 0',
                'z: 1',
                'vertex color: #F00',
                'vertex color'
            );
        })
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 300); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 1',
                'y: 1',
                'z: 0',
                'vertex color: #0FF',
                'vertex color'
            );
        })
        .then(done, done.fail);
    });

    it('@gl should pick correct points after orthographic scroll zoom - scatter3d case', function(done) {
        var fig = {
            data: [{
                x: [0, 1, 0, 1, 0, 1, 0, 1],
                y: [0, 0, 1, 1, 0, 0, 1, 1],
                z: [0, 0, 0, 0, 1, 1, 1, 1],
                marker: { color: ['#000', '#00F', '#0F0', '#0FF', '#F00', '#F0F', '#FF0', '#FFF'] },
                hovertemplate: 'x: %{x}<br>y: %{y}<br>z: %{z}<br>marker color: %{marker.color}',
                type: 'scatter3d',
                mode: 'marker',
                name: 'marker color'
            }],
            layout: {
                width: 600,
                height: 400,
                scene: {
                    camera: {
                        projection: { type: 'orthographic' },
                        eye: { x: 1, y: 1, z: 1 }
                    }
                }
            },
            config: {
                scrollZoom: 'gl3d'
            }
        };

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 200); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 1',
                'y: 1',
                'z: 1',
                'marker color: #FFF',
                'marker color'
            );
        })
        .then(_scroll)
        .then(_scroll)
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 100); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 0',
                'y: 0',
                'z: 1',
                'marker color: #F00',
                'marker color'
            );
        })
        .then(delay(20))
        .then(function() { mouseEvent('mouseover', 300, 300); })
        .then(delay(20))
        .then(function() {
            assertHoverText(
                'x: 1',
                'y: 1',
                'z: 0',
                'marker color: #0FF',
                'marker color'
            );
        })
        .then(done, done.fail);
    });

    it('@gl should pick latest & closest points on hover if two points overlap', function(done) {
        var _mock = Lib.extendDeep({}, mock4);

        function _hover() {
            mouseEvent('mouseover', 0, 0);
            mouseEvent('mouseover', 200, 200);
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_hover', function(eventData) {
                ptData = eventData.points[0];
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverText('x: 1', 'y: 1', 'z: 1', 'third above', 'trace 1');
        })
        .then(done, done.fail);
    });

    describe('propagate colors to hover labels', function() {
        ['marker', 'line'].forEach(function(t) {
            it('@gl scatter3d ' + t + ' colors', function(done) {
                var orange = new Uint8Array(3);
                orange[0] = 255;
                orange[1] = 127;
                orange[2] = 0;

                var color = [
                    'red',
                    [0, 255, 0],
                    'rgba(0,0,255,0.5)',
                    orange,
                    'yellow',
                    // left undefined
                ];

                var _mock = {
                    data: [{
                        type: 'scatter3d',
                        x: [-1, -2, -3, -4, -5, -6],
                        y: [1, 2, 3, 4, 5, 6],
                        z: [0, 0, 0, 0, 0, 0]
                    }],
                    layout: {
                        margin: { t: 50, b: 50, l: 50, r: 50 },
                        width: 600,
                        height: 400,
                        scene: { aspectratio: { x: 2, y: 2, z: 0.5} }
                    }
                };

                if(t === 'marker') {
                    _mock.data[0].mode = 'markers';
                    _mock.data[0].marker = {
                        color: color,
                        size: 20
                    };
                } else {
                    _mock.data[0].mode = 'lines';
                    _mock.data[0].line = {
                        color: color,
                        width: 40
                    };
                }

                Plotly.newPlot(gd, _mock)
                .then(delay(100))
                .then(function() {
                    gd.on('plotly_hover', function(eventData) {
                        ptData = eventData.points[0];
                    });
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 80, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −1', 'y: 1', 'z: 0');
                    assertEventData(-1, 1, 0, 0, 0, t === 'marker' ? {
                        'marker.color': 'red'
                    } : {
                        'line.color': 'red'
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(255, 0, 0)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, 'red');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 169, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −2', 'y: 2', 'z: 0');
                    assertEventData(-2, 2, 0, 0, 1, t === 'marker' ? {
                        'marker.color': [0, 255, 0]
                    } : {
                        'line.color': [0, 255, 0]
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(0, 255, 0)',
                        bordercolor: 'rgb(68, 68, 68)',
                        fontColor: 'rgb(68, 68, 68)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, 'green');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 258, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −3', 'y: 3', 'z: 0');
                    assertEventData(-3, 3, 0, 0, 2, t === 'marker' ? {
                        'marker.color': 'rgba(0,0,255,0.5)'
                    } : {
                        'line.color': 'rgba(0,0,255,0.5)'
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(0, 0, 255)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, 'blue');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 347, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −4', 'y: 4', 'z: 0');
                    assertEventData(-4, 4, 0, 0, 3, t === 'marker' ? {
                        'marker.color': orange
                    } : {
                        'line.color': orange
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(255, 127, 0)',
                        bordercolor: 'rgb(68, 68, 68)',
                        fontColor: 'rgb(68, 68, 68)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, 'orange');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 436, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −5', 'y: 5', 'z: 0');
                    assertEventData(-5, 5, 0, 0, 4, t === 'marker' ? {
                        'marker.color': 'yellow'
                    } : {
                        'line.color': 'yellow'
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(255, 255, 0)',
                        bordercolor: 'rgb(68, 68, 68)',
                        fontColor: 'rgb(68, 68, 68)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, 'yellow');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 525, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −6', 'y: 6', 'z: 0');
                    assertEventData(-6, 6, 0, 0, 5, t === 'marker' ? {
                        'marker.color': undefined
                    } : {
                        'line.color': undefined
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(68, 68, 68)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, 'undefined');
                })
                .then(done, done.fail);
            });

            it('@gl scatter3d ' + t + ' colorscale', function(done) {
                var color = [
                    2,
                    1,
                    0,
                    -1,
                    -2,
                    // left undefined
                ];

                var _mock = {
                    data: [{
                        type: 'scatter3d',
                        x: [-1, -2, -3, -4, -5, -6],
                        y: [1, 2, 3, 4, 5, 6],
                        z: [0, 0, 0, 0, 0, 0]
                    }],
                    layout: {
                        margin: { t: 50, b: 50, l: 50, r: 50 },
                        width: 600,
                        height: 400,
                        scene: { aspectratio: { x: 2, y: 2, z: 0.5} }
                    }
                };

                if(t === 'marker') {
                    _mock.data[0].mode = 'markers';
                    _mock.data[0].marker = {
                        colorscale: 'Portland',
                        color: color,
                        size: 20
                    };
                } else {
                    _mock.data[0].mode = 'lines';
                    _mock.data[0].line = {
                        colorscale: 'Portland',
                        color: color,
                        width: 40
                    };
                }

                Plotly.newPlot(gd, _mock)
                .then(delay(100))
                .then(function() {
                    gd.on('plotly_hover', function(eventData) {
                        ptData = eventData.points[0];
                    });
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 80, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −1', 'y: 1', 'z: 0');
                    assertEventData(-1, 1, 0, 0, 0, t === 'marker' ? {
                        'marker.color': 2
                    } : {
                        'line.color': 2
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(217, 30, 30)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, '1st point');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 169, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −2', 'y: 2', 'z: 0');
                    assertEventData(-2, 2, 0, 0, 1, t === 'marker' ? {
                        'marker.color': 1
                    } : {
                        'line.color': 1
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(242, 143, 56)',
                        bordercolor: 'rgb(68, 68, 68)',
                        fontColor: 'rgb(68, 68, 68)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, '2nd point');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 258, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −3', 'y: 3', 'z: 0');
                    assertEventData(-3, 3, 0, 0, 2, t === 'marker' ? {
                        'marker.color': 0
                    } : {
                        'line.color': 0
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(242, 211, 56)',
                        bordercolor: 'rgb(68, 68, 68)',
                        fontColor: 'rgb(68, 68, 68)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, '3rd point');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 347, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −4', 'y: 4', 'z: 0');
                    assertEventData(-4, 4, 0, 0, 3, t === 'marker' ? {
                        'marker.color': -1
                    } : {
                        'line.color': -1
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(10, 136, 186)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, '4th point');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 436, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −5', 'y: 5', 'z: 0');
                    assertEventData(-5, 5, 0, 0, 4, t === 'marker' ? {
                        'marker.color': -2
                    } : {
                        'line.color': -2
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(12, 51, 131)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, '5th point');
                })
                .then(delay(100))
                .then(function() {
                    mouseEvent('mouseover', 525, 200);
                })
                .then(delay(100))
                .then(function() {
                    assertHoverText('x: −6', 'y: 6', 'z: 0');
                    assertEventData(-6, 6, 0, 0, 5, t === 'marker' ? {
                        'marker.color': undefined
                    } : {
                        'line.color': undefined
                    });
                    assertHoverLabelStyle(d3SelectAll('g.hovertext'), {
                        bgcolor: 'rgb(68, 68, 68)',
                        bordercolor: 'rgb(255, 255, 255)',
                        fontColor: 'rgb(255, 255, 255)',
                        fontSize: 13,
                        fontFamily: 'Arial'
                    }, '6th point');
                })
                .then(done, done.fail);
            });
        });
    });

    it('@gl should emit correct event data on unhover', function(done) {
        var _mock = Lib.extendDeep({}, mock2);
        var x = 655;
        var y = 221;

        function _hover() {
            mouseEvent('mouseover', x, y);
        }

        function _unhover() {
            return new Promise(function(resolve) {
                var x0 = x;
                var y0 = y;
                var initialElement = document.elementFromPoint(x0, y0);
                var canceler = setInterval(function() {
                    x0 -= 2;
                    y0 -= 2;
                    mouseEvent('mouseover', x0, y0);

                    var nowElement = document.elementFromPoint(x0, y0);
                    if(nowElement !== initialElement) {
                        mouseEvent('mouseout', x0, y0, {element: initialElement});
                    }
                }, 10);

                gd.on('plotly_unhover', function(eventData) {
                    clearInterval(canceler);
                    resolve(eventData);
                });

                setTimeout(function() {
                    clearInterval(canceler);
                    resolve(null);
                }, 350);
            });
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(20))
        .then(function() {
            gd.on('plotly_hover', function(eventData) {
                ptData = eventData.points[0];
            });
            gd.on('plotly_unhover', function(eventData) {
                if(eventData) {
                    ptData = eventData.points[0];
                } else {
                    ptData = {};
                }
            });
        })
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertEventData(100.75, -102.63, -102.63, 0, 0, {
                'marker.symbol': 'circle',
                'marker.size': 10,
                'marker.color': 'blue',
                'marker.line.color': 'black'
            });
        })
        .then(_unhover)
        .then(delay(20))
        .then(function() {
            assertEventData(100.75, -102.63, -102.63, 0, 0, {
                'marker.symbol': 'circle',
                'marker.size': 10,
                'marker.color': 'blue',
                'marker.line.color': 'black'
            });
        })
        .then(done, done.fail);
    });
});

describe('hover on traces with (x|y|z|u|v|w)hoverformat and valuehoverformat', function() {
    'use strict';

    var gd, fig;

    beforeEach(function() {
        gd = createGraphDiv();

        fig = {
            layout: {
                hovermode: 'closest',
                width: 400,
                height: 400,
                margin: {
                    t: 0,
                    b: 0,
                    l: 0,
                    r: 0
                }
            }
        };
    });

    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function _hover() {
        mouseEvent('mouseover', 190, 210);
    }

    [
        {type: 'scatter3d', nums: 'x: 0.0\ny: 1.0\nz: 2.0'},
        {type: 'cone', nums: 'x: 0.0\ny: 1.0\nz: 2.0\nu: 0.0030\nv: 0.00400\nw: 0.005000'},
        {type: 'streamtube', nums: 'x: 0.0\ny: 1.0\nz: 2.0\nu: 0.0030\nv: 0.00400\nw: 0.005000'},
    ].forEach(function(t) {
        it('@gl ' + t.type + ' trace', function(done) {
            fig.data = [{
                showscale: false,
                hoverinfo: 'x+y+z+u+v+w',
                xhoverformat: '.1f',
                yhoverformat: '.1f',
                zhoverformat: '.1f',
                uhoverformat: '.4f',
                vhoverformat: '.5f',
                whoverformat: '.6f',
                x: [0],
                y: [1],
                z: [2],
                u: [0.003],
                v: [0.004],
                w: [0.005]
            }];

            fig.data[0].type = t.type;

            Plotly.newPlot(gd, fig)
            .then(delay(20))
            .then(_hover)
            .then(delay(20))
            .then(function() {
                assertHoverLabelContent({
                    name: '',
                    nums: t.nums
                });
            })
            .then(done, done.fail);
        });
    });

    it('@gl surface trace', function(done) {
        fig.data = [{
            showscale: false,
            xhoverformat: '.1f',
            yhoverformat: '.2f',
            zhoverformat: '.3f',
            x: [0, 1],
            y: [0, 1],
            z: [[1, 0], [0, 1]],
            type: 'surface'
        }];

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverLabelContent({
                name: '',
                nums: 'x: 1.0\ny: 1.00\nz: 1.000'
            });
        })
        .then(done, done.fail);
    });

    it('@gl mesh3d trace', function(done) {
        fig.data = [{
            showscale: false,
            xhoverformat: '.1f',
            yhoverformat: '.2f',
            zhoverformat: '.3f',
            x: [0, 1, 2],
            y: [1, 2, 0],
            z: [2, 0, 1],
            i: [0],
            j: [1],
            k: [2],
            type: 'mesh3d'
        }];

        Plotly.newPlot(gd, fig)
        .then(delay(20))
        .then(_hover)
        .then(delay(20))
        .then(function() {
            assertHoverLabelContent({
                name: '',
                nums: 'x: 2.0\ny: 0.00\nz: 1.000'
            });
        })
        .then(done, done.fail);
    });

    [
        {type: 'isosurface', nums: 'x: 1.0\ny: 1.00\nz: 1.000\nvalue: 8.0000'},
        {type: 'volume', nums: 'x: 1.0\ny: 1.00\nz: 1.000\nvalue: 8.0000'},
    ].forEach(function(t) {
        it('@gl ' + t.type + ' trace', function(done) {
            fig.data = [{
                showscale: false,
                hoverinfo: 'x+y+z+u+v+w+value',
                xhoverformat: '.1f',
                yhoverformat: '.2f',
                zhoverformat: '.3f',
                valuehoverformat: '.4f',
                x: [0, 1, 0, 1, 0, 1, 0, 1],
                y: [0, 0, 1, 1, 0, 0, 1, 1],
                z: [0, 0, 0, 0, 1, 1, 1, 1],
                value: [1, 2, 3, 4, 5, 6, 7, 8]
            }];

            fig.data[0].type = t.type;

            Plotly.newPlot(gd, fig)
            .then(delay(20))
            .then(_hover)
            .then(delay(20))
            .then(function() {
                assertHoverLabelContent({
                    name: '',
                    nums: t.nums
                });
            })
            .then(done, done.fail);
        });
    });
});

function f32(n, seed) {
    var a = new Float32Array(n);
    var s = seed;
    for(var i = 0; i < n; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        a[i] = s / 4294967296;
    }
    return a;
}

function cloud(n, extra, seed) {
    seed = seed || 0;
    var t = {type: 'scatter3d', mode: 'markers', x: f32(n, 1 + seed), y: f32(n, 2 + seed), z: f32(n, 3 + seed),
        marker: {size: 10, color: 'blue', line: {width: 0}}};
    for(var k in extra) t[k] = extra[k];
    return t;
}

var PICK_LAYOUT = {width: 600, height: 400, margin: {l: 0, r: 0, t: 0, b: 0}, showlegend: false,
    scene: {camera: {eye: {x: 1.4, y: 1.2, z: 0.9}, projection: {type: 'orthographic'}}}};
var EYE2 = {x: 0.9, y: 1.6, z: 0.8};

describe('Test gl3d pick pass:', function() {
    var gd;

    beforeEach(function() { gd = createGraphDiv(); });
    afterEach(function() {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    function glplot() { return gd._fullLayout.scene._scene.glplot; }
    function draws() { return glplot().pickStats.draws; }
    function layout() { return JSON.parse(JSON.stringify(PICK_LAYOUT)); }
    // the points of the hover events of pointer moves over the cloud
    function hoverTrail() {
        var out = [];
        gd.on('plotly_hover', function(e) {
            // every frame with a hovered point emits the event again: keep the changes
            var p = e.points[0].curveNumber + ':' + e.points[0].pointNumber;
            if(out[out.length - 1] !== p) out.push(p);
        });
        return out;
    }
    // Wait for the frame of the scene that follows a pointer event. With the pick pass in each frame, or with
    // the axis spikes on, the hover events come from that frame, and a frame can take longer than a fixed delay.
    const frame = () =>
        new Promise((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)));
        });
    function moves(list) {
        var p = Promise.resolve();
        list.forEach(function(xy) {
            p = p
                .then(() => {
                    mouseEvent('mousemove', xy[0], xy[1]);
                })
                .then(delay(60))
                .then(frame);
        });
        return p;
    }
    var PATH = [[300, 200], [280, 190], [320, 215], [305, 230]];

    it('@gl draws no pick pass in the frames of a camera change; the first pointer query draws one', function(done) {
        var n0;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(100))
        .then(function() {
            glplot().pickIdleDelay = 0;
            mouseEvent('mousemove', 300, 200);
            n0 = draws();
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(150))
        .then(function() {
            expect(draws()).toBe(n0, 'no pass in the frames after the camera change');
            mouseEvent('mousemove', 310, 205);
            expect(draws()).toBe(n0 + 1, 'the pointer query draws it');
            mouseEvent('mousemove', 320, 210);
            mouseEvent('mousemove', 290, 190);
            expect(draws()).toBe(n0 + 1, 'later queries read the same buffer');
        })
        .then(done, done.fail);
    });

    it('@gl draws the pick pass once the scene has been at rest for pickIdleDelay', function(done) {
        var n0;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(900))
        .then(function() {
            expect(glplot().pickIdleDelay).toBe(120);
            n0 = draws();
            expect(n0).toBeGreaterThan(0);
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(900))
        .then(function() {
            expect(draws()).toBe(n0 + 1);
            mouseEvent('mousemove', 310, 205);
            expect(draws()).toBe(n0 + 1);
        })
        .then(done, done.fail);
    });

    it('@gl draws no pick pass during a drag', function(done) {
        var n0;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(300))
        .then(function() {
            mouseEvent('mousemove', 300, 200);
            n0 = draws();
            mouseEvent('mousedown', 300, 200, {buttons: 1});
        })
        .then(delay(30))
        .then(function() { mouseEvent('mousemove', 320, 205, {buttons: 1}); })
        .then(delay(200))
        .then(function() { mouseEvent('mousemove', 340, 210, {buttons: 1}); })
        .then(delay(200))
        .then(function() {
            expect(draws()).toBe(n0, 'none while the button is held, also past the idle delay');
            mouseEvent('mouseup', 340, 210);
            expect(draws()).toBe(n0 + 1, 'the release queries the buffer');
        })
        .then(done, done.fail);
    });

    it('@gl gives the hover points of the eager pick pass after a camera change', function(done) {
        var lazy, eager;
        Plotly.newPlot(gd, [cloud(3000), cloud(3000, {marker: {size: 10, color: 'red', line: {width: 0}}}, 7)], layout())
        .then(delay(700))
        .then(function() {
            glplot().pickIdleDelay = 0;
            lazy = hoverTrail();
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(700))
        .then(function() { return moves(PATH); })
        .then(function() {
            return Plotly.newPlot(gd, [cloud(3000), cloud(3000, {marker: {size: 10, color: 'red', line: {width: 0}}}, 7)], layout());
        })
        .then(delay(700))
        .then(function() {
            glplot().pickMode = 'eager';
            eager = hoverTrail();
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(700))
        .then(function() { return moves(PATH); })
        .then(function() {
            expect(lazy.length).toBeGreaterThan(1);
            expect(lazy).toEqual(eager);
        })
        .then(done, done.fail);
    });

    it('@gl draws no pick pass when every trace has hoverinfo skip', function(done) {
        var trail;
        Plotly.newPlot(gd, [cloud(3000, {hoverinfo: 'skip'}), cloud(3000, {hoverinfo: 'skip'}, 7)], layout())
        .then(delay(900))
        .then(function() {
            trail = hoverTrail();
            expect(draws()).toBe(0);
            return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
        })
        .then(delay(700))
        .then(function() { return moves(PATH); })
        .then(function() {
            expect(draws()).toBe(0);
            expect(trail.length).toBe(0);
            // a pickable trace brings the pass back
            return Plotly.restyle(gd, {hoverinfo: 'all'}, [1]);
        })
        .then(delay(300))
        .then(function() { return moves(PATH); })
        .then(function() {
            expect(draws()).toBeGreaterThan(0);
            expect(trail.length).toBeGreaterThan(0);
            trail.forEach(function(p) { expect(p.charAt(0)).toBe('1'); });
        })
        .then(done, done.fail);
    });

    it('@gl a skip trace in a mixed scene is still drawn into the pick buffer and hides the points behind it', function(done) {
        // a wall of skip points in front of a pickable wall, seen along x
        function wall(xv, extra) {
            var t = cloud(4000, extra);
            for(var i = 0; i < 4000; i++) t.x[i] = xv;
            t.marker.size = 14;
            return t;
        }
        var L = layout();
        L.scene.camera.eye = {x: 2, y: 0, z: 0};
        var trail;
        Plotly.newPlot(gd, [wall(0), wall(1, {hoverinfo: 'skip'})], L)
        .then(delay(900))
        .then(function() {
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(draws()).toBe(1);
            expect(trail.length).toBe(0);
        })
        .then(done, done.fail);
    });

    it('@gl hovermode false picks only when the button goes down: no hover events, plotly_click works', function(done) {
        var ev = [];
        var L = layout();
        var n0;
        L.scene.hovermode = false;
        Plotly.newPlot(gd, [cloud(3000)], L)
        .then(delay(900))
        .then(function() {
            ['plotly_hover', 'plotly_unhover', 'plotly_click'].forEach(function(n) {
                gd.on(n, function(e) { ev.push(n.slice(7) + (e && e.points ? ':' + e.points[0].pointNumber : '')); });
            });
            expect(glplot().pickOnPress).toBe(true);
            // a slow machine draws more than one frame on the way, and a pass after each: count from the rest
            n0 = draws();
            expect(n0).toBeGreaterThan(0, 'a pass ahead of a press, once the scene is at rest');
            return moves(PATH);
        })
        .then(function() {
            expect(draws()).toBe(n0, 'pointer moves query nothing');
            expect(ev).toEqual([]);
            mouseEvent('mousedown', 300, 200, {buttons: 1});
            expect(draws()).toBe(n0, 'the press reads the pass that was drawn ahead');
        })
        .then(delay(100))
        .then(function() {
            expect(draws()).toBe(n0);
            expect(ev.length).toBeGreaterThan(0);
            ev.forEach(function(e) { expect(e.slice(0, 6)).toBe('click:'); });
            mouseEvent('mouseup', 300, 200);
        })
        .then(delay(100))
        .then(function() {
            ev.length = 0;
            return Plotly.relayout(gd, 'scene.hovermode', 'closest');
        })
        .then(function() {
            expect(glplot().pickOnPress).toBe(false);
            return moves(PATH);
        })
        .then(function() {
            expect(ev.filter(function(e) { return e.slice(0, 6) === 'hover:'; }).length).toBeGreaterThan(0);
        })
        .then(done, done.fail);
    });

    [false, 'closest'].forEach(function(hovermode) {
        it('@gl draws the pick pass ahead of the first click after a camera change, hovermode ' + hovermode, function(done) {
            var clicks = [];
            var L = layout();
            var EYE1 = L.scene.camera.eye;
            var n0, first;
            var reads = 0;
            L.scene.hovermode = hovermode;
            // the pick passes drawn inside the handler of a press; the frame after the press emits plotly_click
            function press() {
                var n = draws();
                mouseEvent('mousedown', 300, 200, {buttons: 1});
                return draws() - n;
            }
            function release() { mouseEvent('mouseup', 300, 200); }
            // the press is at a place that holds a point with the first camera; each round leaves that camera and returns
            Plotly.newPlot(gd, [cloud(3000), cloud(3000, {marker: {size: 10, color: 'red', line: {width: 0}}}, 7)], L)
            .then(delay(900))
            .then(function() {
                gd.on('plotly_click', function(e) { clicks.push(e.points[0].curveNumber + ':' + e.points[0].pointNumber); });
                // today's path: no pass ahead, the press draws the pass in its handler
                glplot().pickIdleDelay = 0;
                return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
            })
            .then(delay(900))
            .then(function() { return Plotly.relayout(gd, 'scene.camera.eye', EYE1); })
            .then(delay(900))
            .then(function() {
                expect(press()).toBe(1, 'without a pass ahead, the press draws it');
            })
            .then(delay(100))
            .then(release)
            .then(function() {
                expect(clicks.length).toBe(1);
                first = clicks[0];
                expect(first).toBeDefined();
                glplot().pickIdleDelay = 120;
                return Plotly.relayout(gd, 'scene.camera.eye', EYE2);
            })
            .then(delay(900))
            .then(function() {
                n0 = draws();
                var gl = glplot().gl;
                var readPixels = gl.readPixels;
                gl.readPixels = function() {
                    reads++;
                    return readPixels.apply(gl, arguments);
                };
                return Plotly.relayout(gd, 'scene.camera.eye', EYE1);
            })
            .then(delay(900))
            .then(function() {
                expect(draws()).toBe(n0 + 1, 'one pass after the scene came to rest');
                expect(reads).toBe(0, 'the pass ahead is not read back: a read-back waits for the GPU');
                expect(press()).toBe(0, 'the press draws no pick pass');
                expect(reads).toBeGreaterThan(0, 'the press reads the buffer');
            })
            .then(delay(100))
            .then(release)
            .then(function() {
                expect(draws()).toBe(n0 + 1);
                expect(clicks.length).toBe(2);
                expect(clicks[1]).toBe(first, 'the same point as without the pass ahead');
            })
            .then(done, done.fail);
        });
    });

    it('@gl draws no pick pass ahead while a button is held, and one after the release without hover', function(done) {
        var L = layout();
        var n0;
        L.scene.hovermode = false;
        Plotly.newPlot(gd, [cloud(3000)], L)
        .then(delay(900))
        .then(function() {
            n0 = draws();
            mouseEvent('mousemove', 300, 200);
            mouseEvent('mousedown', 300, 200, {buttons: 1});
            n0 = draws();
        })
        .then(delay(30))
        .then(function() { mouseEvent('mousemove', 320, 205, {buttons: 1}); })
        .then(delay(300))
        .then(function() { mouseEvent('mousemove', 340, 210, {buttons: 1}); })
        .then(delay(300))
        .then(function() {
            expect(draws()).toBe(n0, 'none while the button is held, also past the idle delay');
            mouseEvent('mouseup', 340, 210);
            expect(draws()).toBe(n0, 'the release queries nothing');
        })
        .then(delay(900))
        .then(function() {
            expect(draws()).toBe(n0 + 1, 'one pass at rest after the rotation');
        })
        .then(done, done.fail);
    });

    it('@gl gives no hover for a pointer event right after the first frame of a scene', function(done) {
        // A pointer that rests on a scene sends an event when the canvas appears, right after the first frame.
        // The pick pass in the frame was read back 1 ms later, so that event found nothing, and the pointer got no label
        // until it moved. The pick pass on demand must answer the same way.
        const labels = () => document.querySelectorAll('g.hovertext').length;
        Plotly.newPlot(gd, Lib.extendDeep({}, mesh3dcoloringMock))
            .then(() => {
                mouseEvent('mousemove', 600, 200);
            })
            .then(frame)
            .then(() => {
                expect(labels()).toBe(0, 'no label for the event right after the first frame');
            })
            .then(delay(300))
            .then(() => {
                expect(labels()).toBe(0, 'and none later without a pointer event');
                mouseEvent('mousemove', 601, 201);
            })
            .then(delay(20))
            .then(frame)
            .then(() => {
                expect(labels()).toBe(1, 'the mesh is under that pointer: a move at rest finds it');
            })
            .then(done, done.fail);
    });

    it('@gl a hover move draws no frame when the axis spikes are off, and gives the same events', function(done) {
        function run(spikes) {
            var L = layout();
            ['xaxis', 'yaxis', 'zaxis'].forEach(function(a) { L.scene[a] = {showspikes: spikes}; });
            var ev = [];
            var frames = 0;
            return Plotly.newPlot(gd, [cloud(3000)], L)
            .then(delay(900))
            .then(function() {
                var o = glplot().objects[0];
                var draw = o.draw;
                o.draw = function() {
                    frames++;
                    return draw.apply(this, arguments);
                };
                gd.on('plotly_hover', function(e) { ev.push('hover:' + e.points[0].pointNumber); });
                gd.on('plotly_unhover', function() { ev.push('unhover'); });
                gd.on('plotly_click', function(e) { ev.push('click:' + e.points[0].pointNumber); });
                return moves(PATH);
            })
            .then(function() { mouseEvent('mousedown', 305, 230, {buttons: 1}); })
            .then(delay(60))
            .then(frame)
            .then(function() { mouseEvent('mouseup', 305, 230); })
            .then(delay(60))
            .then(frame)
            .then(function() { return moves([[5, 5]]); })
            .then(function() {
                expect(document.querySelectorAll('g.hovertext').length).toBe(0);
                return {ev: ev, frames: frames};
            });
        }
        var off;
        run(false)
        .then(function(r) {
            off = r;
            expect(r.frames).toBe(0, 'no frame for the hover moves, the click and the unhover');
            expect(r.ev.length).toBeGreaterThan(PATH.length);
            expect(r.ev[r.ev.length - 1]).toBe('unhover');
            return run(true);
        })
        .then(function(on) {
            expect(on.frames).toBeGreaterThan(PATH.length - 1, 'with spikes every hover move draws a frame');
            expect(off.ev).toEqual(on.ev);
        })
        .then(done, done.fail);
    });

    it('@gl a trace with more points than a pick id can tell apart is drawn but never picked, and says so', function(done) {
        var convert = require('../../../src/traces/scatter3d/convert');
        var max = convert.maxPickPoints;
        expect(max).toBe(16777215);
        convert.maxPickPoints = 2000;
        spyOn(Lib, 'warn');
        var trail;
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(900))
        .then(function() {
            var o = glplot().objects[0];
            expect(Lib.warn).toHaveBeenCalled();
            expect(Lib.warn.calls.argsFor(0)[0]).toMatch(/3000 points/);
            expect(o.pointCount).toBe(3000);
            expect(o.noPick).toBe(true);
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(trail.length).toBe(0);
            expect(draws()).toBe(0);
            Lib.warn.calls.reset();
            return Plotly.newPlot(gd, [cloud(2000)], layout());
        })
        .then(delay(900))
        .then(function() {
            expect(Lib.warn).not.toHaveBeenCalled();
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(trail.length).toBeGreaterThan(0);
            // gl-scatter3d itself gives no hit for a cloud above 2^24 - 1 points
            var o = glplot().objects[0];
            var n = o.pointCount;
            expect(o.pick({id: o.pickId, value: [0, 0, 7]})).not.toBe(null);
            o.pointCount = 16777216;
            expect(o.pick({id: o.pickId, value: [0, 0, 7]})).toBe(null);
            o.pointCount = n;
        })
        .then(function() { convert.maxPickPoints = max; }, function(e) {
            convert.maxPickPoints = max;
            throw e;
        })
        .then(done, done.fail);
    });

    it('@gl a disc trace of typed positions above the pick id range keeps no hover positions', function(done) {
        var convert = require('../../../src/traces/scatter3d/convert');
        var max = convert.maxPickPoints;
        convert.maxPickPoints = 2000;
        spyOn(Lib, 'warn');
        var trail;
        var fig = layout();
        fig.scene.markerrender = 'disc';
        Plotly.newPlot(gd, [cloud(3000)], fig)
        .then(delay(900))
        .then(function() {
            var trace = gd._fullLayout.scene._scene.traces[gd._fullData[0].uid];
            var o = trace.scatterPlot;
            expect(Lib.warn).toHaveBeenCalled();
            expect(o.discActive).toBe(true);
            expect(o.vertexCount).toBe(3000, 'the cloud is drawn');
            expect(o.noPick).toBe(true);
            expect(trace.dataPoints.length).toBe(0);
            trail = hoverTrail();
            return moves(PATH);
        })
        .then(function() {
            expect(trail.length).toBe(0);
            expect(draws()).toBe(0);
        })
        .then(function() { convert.maxPickPoints = max; }, function(e) {
            convert.maxPickPoints = max;
            throw e;
        })
        .then(done, done.fail);
    });

    it('@gl a purge with a pending idle timer does not throw', function(done) {
        Plotly.newPlot(gd, [cloud(3000)], layout())
        .then(delay(50))
        .then(function() { return Plotly.relayout(gd, 'scene.camera.eye', EYE2); })
        .then(delay(30))
        .then(function() { Plotly.purge(gd); })
        .then(delay(300))
        .then(done, done.fail);
    });
});
