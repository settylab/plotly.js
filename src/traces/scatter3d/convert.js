'use strict';

var createLinePlot = require('../../../stackgl_modules').gl_line3d;
var createScatterPlot = require('../../../stackgl_modules').gl_scatter3d;
var createErrorBars = require('../../../stackgl_modules').gl_error3d;
var createMesh = require('../../../stackgl_modules').gl_mesh3d;
var triangulate = require('../../../stackgl_modules').delaunay_triangulate;

var Lib = require('../../lib');
var str2RgbaArray = require('../../lib/str2rgbarray');
var formatColor = require('../../lib/gl_format_color').formatColor;
var makeBubbleSizeFn = require('../scatter/make_bubble_size_func');
var DASH_PATTERNS = require('../../constants/gl3d_dashes').default;
var MARKER_SYMBOLS = require('../../constants/gl3d_markers').default;

var Axes = require('../../plots/cartesian/axes');
var appendArrayPointValue = require('../../components/fx/helpers').appendArrayPointValue;

var calculateError = require('./calc_errors');

function LineWithMarkers(scene, uid) {
    this.scene = scene;
    this.uid = uid;
    this.linePlot = null;
    this.scatterPlot = null;
    this.errorBars = null;
    this.textMarkers = null;
    this.delaunayMesh = null;
    this.color = null;
    this.mode = '';
    this.dataPoints = [];
    this.axesBounds = [
        [-Infinity, -Infinity, -Infinity],
        [Infinity, Infinity, Infinity]
    ];
    this.textLabels = null;
    this.data = null;
}

var proto = LineWithMarkers.prototype;

proto.handlePick = function (selection) {
    if (
        selection.object &&
        (selection.object === this.linePlot ||
            selection.object === this.delaunayMesh ||
            selection.object === this.textMarkers ||
            selection.object === this.scatterPlot)
    ) {
        var ind = (selection.index = selection.data.index);

        if (selection.object.highlight) {
            selection.object.highlight(null);
        }
        if (this.scatterPlot) {
            selection.object = this.scatterPlot;
            this.scatterPlot.highlight(selection.data);
        }

        selection.textLabel = '';
        if (this.textLabels) {
            if (Lib.isArrayOrTypedArray(this.textLabels)) {
                if (this.textLabels[ind] || this.textLabels[ind] === 0) {
                    selection.textLabel = this.textLabels[ind];
                }
            } else {
                selection.textLabel = this.textLabels;
            }
        }

        selection.traceCoordinate = [this.data.x[ind], this.data.y[ind], this.data.z[ind]];

        return true;
    }
};

function constructDelaunay(points, color, axis) {
    var u = (axis + 1) % 3;
    var v = (axis + 2) % 3;
    var filteredPoints = [];
    var filteredIds = [];
    var i;

    for (i = 0; i < points.length; ++i) {
        var p = points[i];
        if (isNaN(p[u]) || !isFinite(p[u]) || isNaN(p[v]) || !isFinite(p[v])) {
            continue;
        }
        filteredPoints.push([p[u], p[v]]);
        filteredIds.push(i);
    }
    var cells = triangulate(filteredPoints);
    for (i = 0; i < cells.length; ++i) {
        var c = cells[i];
        for (var j = 0; j < c.length; ++j) {
            c[j] = filteredIds[c[j]];
        }
    }
    return {
        positions: points,
        cells: cells,
        meshColor: color
    };
}

function calculateErrorParams(errors) {
    var capSize = [0.0, 0.0, 0.0];
    var color = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0]
    ];
    var lineWidth = [1.0, 1.0, 1.0];

    for (var i = 0; i < 3; i++) {
        var e = errors[i];

        if (e && e.copy_zstyle !== false && errors[2].visible !== false) e = errors[2];
        if (!e || !e.visible) continue;

        capSize[i] = e.width / 2; // ballpark rescaling
        color[i] = str2RgbaArray(e.color);
        lineWidth[i] = e.thickness;
    }

    return { capSize: capSize, color: color, lineWidth: lineWidth };
}

function parseAlignmentX(a) {
    if (a === null || a === undefined) return 0;

    return a.indexOf('left') > -1 ? -1 : a.indexOf('right') > -1 ? 1 : 0;
}

function parseAlignmentY(a) {
    if (a === null || a === undefined) return 0;

    return a.indexOf('top') > -1 ? -1 : a.indexOf('bottom') > -1 ? 1 : 0;
}

function calculateTextOffset(tp) {
    // Read out text properties

    var defaultAlignmentX = 0;
    var defaultAlignmentY = 0;

    var textOffset = [defaultAlignmentX, defaultAlignmentY];

    if (Array.isArray(tp)) {
        for (var i = 0; i < tp.length; i++) {
            textOffset[i] = [defaultAlignmentX, defaultAlignmentY];
            if (tp[i]) {
                textOffset[i][0] = parseAlignmentX(tp[i]);
                textOffset[i][1] = parseAlignmentY(tp[i]);
            }
        }
    } else {
        textOffset[0] = parseAlignmentX(tp);
        textOffset[1] = parseAlignmentY(tp);
    }

    return textOffset;
}

function calculateSize(sizeIn, sizeFn) {
    // rough parity with Plotly 2D markers
    return sizeFn(sizeIn * 4);
}

function calculateSymbol(symbolIn) {
    return MARKER_SYMBOLS[symbolIn];
}

function formatParam(paramIn, len, calculate, dflt, extraFn) {
    var paramOut = null;

    if (Lib.isArrayOrTypedArray(paramIn)) {
        paramOut = [];

        for (var i = 0; i < len; i++) {
            if (paramIn[i] === undefined) paramOut[i] = dflt;
            else paramOut[i] = calculate(paramIn[i], extraFn);
        }
    } else paramOut = calculate(paramIn, Lib.identity);

    return paramOut;
}

// Typed x, y, and z of a trace with markers only, on linear axes, convert to
// one Float32Array (x, y, z for each point) and not to one array for each point.
function isFlat(data, sceneLayout, x, y, z, len) {
    if (!Lib.isTypedArray(x) || !Lib.isTypedArray(y) || !Lib.isTypedArray(z)) return false;
    if (sceneLayout.xaxis.type !== 'linear' || sceneLayout.yaxis.type !== 'linear' || sceneLayout.zaxis.type !== 'linear') {
        return false;
    }
    if (data.mode !== 'markers' || data.surfaceaxis >= 0) return false;
    if (['error_x', 'error_y', 'error_z'].some((e) => data[e]?.visible)) return false;
    const p = data.projection;
    if (p && (p.x?.show || p.y?.show || p.z?.show)) return false;
    return y.length >= len && z.length >= len;
}

function flatPositions(data, scaleFactor, x, y, z, len) {
    const [sx, sy, sz] = scaleFactor;
    const out = new Float32Array(3 * len);
    // The scene scanned these arrays for its bounds, and every point is finite.
    // The scale is positive, so the bounds of the products are the products of the bounds.
    const tb = data._typedBounds;
    if (tb && tb.x === x && tb.y === y && tb.z === z && x.length === len && sx > 0 && sy > 0 && sz > 0) {
        for (let i = 0, o = 0; i < len; i++, o += 3) {
            out[o] = x[i] * sx;
            out[o + 1] = y[i] * sy;
            out[o + 2] = z[i] * sz;
        }
        out.bounds = [
            [tb.lo[0] * sx, tb.lo[1] * sy, tb.lo[2] * sz],
            [tb.hi[0] * sx, tb.hi[1] * sy, tb.hi[2] * sz]
        ];
        out.finite = true;
        return out;
    }
    // Bounds of the finite points, from the same doubles as the conversion of one point at a time
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0, o = 0; i < len; i++, o += 3) {
        const a = x[i] * sx;
        const b = y[i] * sy;
        const c = z[i] * sz;
        out[o] = a;
        out[o + 1] = b;
        out[o + 2] = c;
        if (a - a === 0 && b - b === 0 && c - c === 0) {
            if (a < lo[0]) lo[0] = a;
            if (a > hi[0]) hi[0] = a;
            if (b < lo[1]) lo[1] = b;
            if (b > hi[1]) hi[1] = b;
            if (c < lo[2]) lo[2] = c;
            if (c > hi[2]) hi[2] = c;
        }
    }
    out.bounds = [lo, hi];
    return out;
}

// The same range of the same buffer holds the same data, also in a new view object.
const rangeOf = (a) => ({ buffer: a.buffer, offset: a.byteOffset, length: a.length });
const sameRange = (r, a) => r.buffer === a.buffer && r.offset === a.byteOffset && r.length === a.length;

/**
 * Tell if hover and click can never select a point of the trace.
 *
 * The pick buffer holds 24 bits of the point index. The ids of a longer trace
 * name other points, so such a trace gets no hover and no click. The function logs a warning for it.
 *
 * @param data - the full trace
 * @param len - the number of points
 * @returns true for `hoverinfo: 'skip'` and for a trace above `maxPickPoints`
 */
function neverPicked(data, len) {
    if (data.hoverinfo === 'skip') return true;
    const max = createLineWithMarkers.maxPickPoints;
    if (len <= max) return false;
    Lib.warn(
        `scatter3d trace ${data.index} has ${len} points. Hover and click cannot tell more than ${max} apart, ` +
            'so the trace gets neither. Split the trace, or set hoverinfo to *skip*.'
    );
    return true;
}

function convertPlotlyOptions(scene, data, self, sendPositions) {
    var points = [];
    var sceneLayout = scene.fullSceneLayout;
    var scaleFactor = scene.dataScale;
    var xaxis = sceneLayout.xaxis;
    var yaxis = sceneLayout.yaxis;
    var zaxis = sceneLayout.zaxis;
    var marker = data.marker;
    var line = data.line;
    var x = data.x || [];
    var y = data.y || [];
    var z = data.z || [];
    var len = x.length;
    var xcalendar = data.xcalendar;
    var ycalendar = data.ycalendar;
    var zcalendar = data.zcalendar;
    var xc, yc, zc;
    var params, i;
    var text;

    // gl-scatter3d keeps the positions of the last update when the same data
    // comes again at the same scale: the same buffer ranges and `layout.datarevision`.
    const flat = isFlat(data, sceneLayout, x, y, z, len);
    const skip = neverPicked(data, len);
    const rev = scene.fullLayout.datarevision;
    const key = self?._flatKey;
    const kept =
        flat &&
        !sendPositions &&
        !!key &&
        !!self.scatterPlot?.flatState &&
        key.n === len &&
        key.rev === rev &&
        key.skip === skip &&
        key.scale.every((s, j) => s === scaleFactor[j]) &&
        sameRange(key.x, x) &&
        sameRange(key.y, y) &&
        sameRange(key.z, z);
    if (self && !kept) {
        self._flatKey = flat
            ? { x: rangeOf(x), y: rangeOf(y), z: rangeOf(z), n: len, rev, skip, scale: scaleFactor.slice() }
            : null;
    }

    if (kept) {
        // A trace with hover keeps the flat positions for the hover label
        points = skip ? null : self.dataPoints;
    } else if (flat) {
        points = flatPositions(data, scaleFactor, x, y, z, len);
    } else {
        // Convert points
        for (i = 0; i < len; i++) {
            // sanitize numbers and apply transforms based on axes.type
            xc = xaxis.d2l(x[i], 0, xcalendar) * scaleFactor[0];
            yc = yaxis.d2l(y[i], 0, ycalendar) * scaleFactor[1];
            zc = zaxis.d2l(z[i], 0, zcalendar) * scaleFactor[2];

            points[i] = [xc, yc, zc];
        }
    }

    // convert text
    if (flat && !Lib.isArrayOrTypedArray(data.text)) {
        // One text for all the points of a trace with markers only needs no array
        text = data.text;
    } else if (Array.isArray(data.text)) {
        text = data.text;
    } else if (Lib.isTypedArray(data.text)) {
        text = Array.from(data.text);
    } else if (data.text !== undefined) {
        text = new Array(len);
        for (i = 0; i < len; i++) text[i] = data.text;
    }

    function formatter(axName, val) {
        var ax = sceneLayout[axName];
        return Axes.tickText(ax, ax.d2l(val), true).text;
    }

    // check texttemplate
    var texttemplate = data.texttemplate;
    if (texttemplate) {
        var fullLayout = scene.fullLayout;
        var d3locale = fullLayout._d3locale;
        var isArray = Array.isArray(texttemplate);
        var N = isArray ? Math.min(texttemplate.length, len) : len;
        var txt = isArray
            ? function (i) {
                  return texttemplate[i];
              }
            : function () {
                  return texttemplate;
              };

        text = new Array(N);

        for (i = 0; i < N; i++) {
            var d = { x: x[i], y: y[i], z: z[i] };
            var labels = {
                xLabel: formatter('xaxis', x[i]),
                yLabel: formatter('yaxis', y[i]),
                zLabel: formatter('zaxis', z[i])
            };
            var pointValues = {};
            appendArrayPointValue(pointValues, data, i);
            text[i] = Lib.texttemplateString({
                data: [pointValues, d, data._meta],
                fallback: data.texttemplatefallback,
                labels,
                locale: d3locale,
                template: txt(i)
            });
        }
    }

    // Build object parameters
    params = {
        position: points,
        positionsKept: kept,
        skip: flat && skip,
        neverPicked: skip,
        mode: data.mode,
        text: text
    };

    if ('line' in data) {
        params.lineColor = formatColor(line, 1, len);
        params.lineWidth = line.width;
        params.lineDashes = line.dash;
    }

    if ('marker' in data) {
        var sizeFn = makeBubbleSizeFn(data);

        params.scatterColor = formatColor(marker, 1, len);
        params.scatterSize = formatParam(marker.size, len, calculateSize, 20, sizeFn);
        params.scatterMarker = formatParam(marker.symbol, len, calculateSymbol, '●');
        params.scatterLineWidth = marker.line.width; // arrayOk === false
        params.scatterLineColor = formatColor(marker.line, 1, len);
        params.scatterAngle = 0;
    }

    if ('textposition' in data) {
        params.textOffset = calculateTextOffset(data.textposition);
        params.textColor = formatColor(data.textfont, 1, len);
        params.textSize = formatParam(data.textfont.size, len, Lib.identity, 12);
        params.textFontFamily = data.textfont.family;
        params.textFontWeight = data.textfont.weight;
        params.textFontStyle = data.textfont.style;
        params.textFontVariant = data.textfont.variant;
        params.textAngle = 0;
    }

    var dims = ['x', 'y', 'z'];
    params.project = [false, false, false];
    params.projectScale = [1, 1, 1];
    params.projectOpacity = [1, 1, 1];
    for (i = 0; i < 3; ++i) {
        var projection = data.projection[dims[i]];
        if ((params.project[i] = projection.show)) {
            params.projectOpacity[i] = projection.opacity;
            params.projectScale[i] = projection.scale;
        }
    }

    params.errorBounds = calculateError(data, scaleFactor, sceneLayout);

    var errorParams = calculateErrorParams([data.error_x, data.error_y, data.error_z]);
    params.errorColor = errorParams.color;
    params.errorLineWidth = errorParams.lineWidth;
    params.errorCapSize = errorParams.capSize;

    params.delaunayAxis = data.surfaceaxis;
    params.delaunayColor = str2RgbaArray(data.surfacecolor);

    return params;
}

function _arrayToColor(color) {
    if (Lib.isArrayOrTypedArray(color)) {
        var c = color[0];

        if (Lib.isArrayOrTypedArray(c)) color = c;

        return (
            'rgb(' +
            color.slice(0, 3).map(function (x) {
                return Math.round(x * 255);
            }) +
            ')'
        );
    }

    return null;
}

function arrayToColor(colors) {
    if (!Lib.isArrayOrTypedArray(colors)) {
        return null;
    }

    if (colors.length === 4 && typeof colors[0] === 'number') {
        return _arrayToColor(colors);
    }

    return colors.map(_arrayToColor);
}

proto.update = function (data) {
    var gl = this.scene.glplot.gl;
    var lineOptions;
    var scatterOptions;
    var errorOptions;
    var textOptions;
    var dashPattern = DASH_PATTERNS.solid;

    // Save data
    this.data = data;

    // Run data conversion
    var options = convertPlotlyOptions(this.scene, data, this);

    if ('mode' in options) {
        this.mode = options.mode;
    }
    if ('lineDashes' in options) {
        if (options.lineDashes in DASH_PATTERNS) {
            dashPattern = DASH_PATTERNS[options.lineDashes];
        }
    }

    this.color = arrayToColor(options.scatterColor) || arrayToColor(options.lineColor);

    // Save data points. A flat trace without hover keeps none.
    if (!options.positionsKept) this.dataPoints = options.skip ? [] : options.position;

    lineOptions = {
        gl: this.scene.glplot.gl,
        position: options.position,
        color: options.lineColor,
        lineWidth: options.lineWidth || 1,
        dashes: dashPattern[0],
        dashScale: dashPattern[1],
        opacity: data.opacity,
        connectGaps: data.connectgaps
    };

    if (this.mode.indexOf('lines') !== -1) {
        if (this.linePlot) this.linePlot.update(lineOptions);
        else {
            this.linePlot = createLinePlot(lineOptions);
            this.linePlot._trace = this;
            this.scene.glplot.add(this.linePlot);
        }
    } else if (this.linePlot) {
        this.scene.glplot.remove(this.linePlot);
        this.linePlot.dispose();
        this.linePlot = null;
    }

    // N.B. marker.opacity must be a scalar for performance
    var scatterOpacity = data.opacity;
    if (data.marker && data.marker.opacity !== undefined) scatterOpacity *= data.marker.opacity;

    scatterOptions = {
        gl: this.scene.glplot.gl,
        position: options.position,
        color: options.scatterColor,
        size: options.scatterSize,
        glyph: options.scatterMarker,
        opacity: scatterOpacity,
        orthographic: true,
        markerRender: this.scene.fullSceneLayout.markerrender,
        positionsKept: options.positionsKept,
        pick: !options.neverPicked,
        lineWidth: options.scatterLineWidth,
        lineColor: options.scatterLineColor,
        project: options.project,
        projectScale: options.projectScale,
        projectOpacity: options.projectOpacity
    };

    if (this.mode.indexOf('markers') !== -1) {
        if (this.scatterPlot) {
            this.scatterPlot.update(scatterOptions);
            if (this.scatterPlot.positionsMissing) {
                // gl-scatter3d draws this update on another marker path, which needs the positions
                options = convertPlotlyOptions(this.scene, data, this, true);
                this.dataPoints = options.skip ? [] : options.position;
                scatterOptions.position = options.position;
                scatterOptions.positionsKept = false;
                this.scatterPlot.update(scatterOptions);
            }
        } else {
            this.scatterPlot = createScatterPlot(scatterOptions);
            this.scatterPlot._trace = this;
            this.scatterPlot.highlightScale = 1;
            this.scene.glplot.add(this.scatterPlot);
        }
        this.scatterPlot.alwaysOnTop = !!data.alwaysontop;
    } else if (this.scatterPlot) {
        this.scene.glplot.remove(this.scatterPlot);
        this.scatterPlot.dispose();
        this.scatterPlot = null;
    }

    textOptions = {
        gl: this.scene.glplot.gl,
        position: options.position,
        glyph: options.text,
        color: options.textColor,
        size: options.textSize,
        angle: options.textAngle,
        alignment: options.textOffset,
        font: options.textFontFamily,
        fontWeight: options.textFontWeight,
        fontStyle: options.textFontStyle,
        fontVariant: options.textFontVariant,
        orthographic: true,
        lineWidth: 0,
        project: false,
        opacity: data.opacity
    };

    this.textLabels = data.hovertext || data.text;

    if (this.mode.indexOf('text') !== -1) {
        if (this.textMarkers) this.textMarkers.update(textOptions);
        else {
            this.textMarkers = createScatterPlot(textOptions);
            this.textMarkers._trace = this;
            this.textMarkers.highlightScale = 1;
            this.scene.glplot.add(this.textMarkers);
        }
    } else if (this.textMarkers) {
        this.scene.glplot.remove(this.textMarkers);
        this.textMarkers.dispose();
        this.textMarkers = null;
    }

    errorOptions = {
        gl: this.scene.glplot.gl,
        position: options.position,
        color: options.errorColor,
        error: options.errorBounds,
        lineWidth: options.errorLineWidth,
        capSize: options.errorCapSize,
        opacity: data.opacity
    };
    if (this.errorBars) {
        if (options.errorBounds) {
            this.errorBars.update(errorOptions);
        } else {
            this.scene.glplot.remove(this.errorBars);
            this.errorBars.dispose();
            this.errorBars = null;
        }
    } else if (options.errorBounds) {
        this.errorBars = createErrorBars(errorOptions);
        this.errorBars._trace = this;
        this.scene.glplot.add(this.errorBars);
    }

    if (options.delaunayAxis >= 0) {
        var delaunayOptions = constructDelaunay(options.position, options.delaunayColor, options.delaunayAxis);
        delaunayOptions.opacity = data.opacity;

        if (this.delaunayMesh) {
            this.delaunayMesh.update(delaunayOptions);
        } else {
            delaunayOptions.gl = gl;
            this.delaunayMesh = createMesh(delaunayOptions);
            this.delaunayMesh._trace = this;
            this.scene.glplot.add(this.delaunayMesh);
        }
    } else if (this.delaunayMesh) {
        this.scene.glplot.remove(this.delaunayMesh);
        this.delaunayMesh.dispose();
        this.delaunayMesh = null;
    }
};

proto.dispose = function () {
    if (this.linePlot) {
        this.scene.glplot.remove(this.linePlot);
        this.linePlot.dispose();
    }
    if (this.scatterPlot) {
        this.scene.glplot.remove(this.scatterPlot);
        this.scatterPlot.dispose();
    }
    if (this.errorBars) {
        this.scene.glplot.remove(this.errorBars);
        this.errorBars.dispose();
    }
    if (this.textMarkers) {
        this.scene.glplot.remove(this.textMarkers);
        this.textMarkers.dispose();
    }
    if (this.delaunayMesh) {
        this.scene.glplot.remove(this.delaunayMesh);
        this.delaunayMesh.dispose();
    }
};

function createLineWithMarkers(scene, data) {
    var plot = new LineWithMarkers(scene, data.uid);
    plot.update(data);
    return plot;
}

// The pick ids of one trace: 0 to 2^24 - 2. The last value means no point.
createLineWithMarkers.maxPickPoints = 16777215;

module.exports = createLineWithMarkers;
