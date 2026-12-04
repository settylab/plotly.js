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
var DASH_PATTERNS = require('../../constants/gl3d_dashes');
var MARKER_SYMBOLS = require('../../constants/gl3d_markers');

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

proto.handlePick = function(selection) {
    if(selection.object &&
        (selection.object === this.linePlot ||
         selection.object === this.delaunayMesh ||
         selection.object === this.textMarkers ||
         selection.object === this.scatterPlot)
    ) {
        var ind = selection.index = selection.data.index;

        if(selection.object.highlight) {
            selection.object.highlight(null);
        }
        if(this.scatterPlot) {
            selection.object = this.scatterPlot;
            this.scatterPlot.highlight(selection.data);
        }

        selection.textLabel = '';
        if(this.textLabels) {
            if(Lib.isArrayOrTypedArray(this.textLabels)) {
                if(this.textLabels[ind] || this.textLabels[ind] === 0) {
                    selection.textLabel = this.textLabels[ind];
                }
            } else {
                selection.textLabel = this.textLabels;
            }
        }

        selection.traceCoordinate = [
            this.data.x[ind],
            this.data.y[ind],
            this.data.z[ind]
        ];

        return true;
    }
};

function constructDelaunay(points, color, axis) {
    var u = (axis + 1) % 3;
    var v = (axis + 2) % 3;
    var filteredPoints = [];
    var filteredIds = [];
    var i;

    for(i = 0; i < points.length; ++i) {
        var p = points[i];
        if(isNaN(p[u]) || !isFinite(p[u]) ||
           isNaN(p[v]) || !isFinite(p[v])) {
            continue;
        }
        filteredPoints.push([p[u], p[v]]);
        filteredIds.push(i);
    }
    var cells = triangulate(filteredPoints);
    for(i = 0; i < cells.length; ++i) {
        var c = cells[i];
        for(var j = 0; j < c.length; ++j) {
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
    var color = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    var lineWidth = [1.0, 1.0, 1.0];

    for(var i = 0; i < 3; i++) {
        var e = errors[i];

        if(e && e.copy_zstyle !== false && errors[2].visible !== false) e = errors[2];
        if(!e || !e.visible) continue;

        capSize[i] = e.width / 2;  // ballpark rescaling
        color[i] = str2RgbaArray(e.color);
        lineWidth[i] = e.thickness;
    }

    return {capSize: capSize, color: color, lineWidth: lineWidth};
}

function parseAlignmentX(a) {
    if(a === null || a === undefined) return 0;

    return (a.indexOf('left') > -1) ? -1 :
           (a.indexOf('right') > -1) ? 1 : 0;
}

function parseAlignmentY(a) {
    if(a === null || a === undefined) return 0;

    return (a.indexOf('top') > -1) ? -1 :
           (a.indexOf('bottom') > -1) ? 1 : 0;
}

function calculateTextOffset(tp) {
    // Read out text properties

    var defaultAlignmentX = 0;
    var defaultAlignmentY = 0;

    var textOffset = [
        defaultAlignmentX,
        defaultAlignmentY
    ];

    if(Array.isArray(tp)) {
        for(var i = 0; i < tp.length; i++) {
            textOffset[i] = [
                defaultAlignmentX,
                defaultAlignmentY
            ];
            if(tp[i]) {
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

    if(Lib.isArrayOrTypedArray(paramIn)) {
        paramOut = [];

        for(var i = 0; i < len; i++) {
            if(paramIn[i] === undefined) paramOut[i] = dflt;
            else paramOut[i] = calculate(paramIn[i], extraFn);
        }
    } else paramOut = calculate(paramIn, Lib.identity);

    return paramOut;
}


// AnnZarro: the positions of a markers-only trace whose x, y and z are typed
// arrays on linear axes, as one Float32Array (scaled like the per-point path:
// the same float32 values), or null for any other trace
function flatEligible(data, sceneLayout, x, y, z, len) {
    if(!Lib.isTypedArray(x) || !Lib.isTypedArray(y) || !Lib.isTypedArray(z)) return false;
    if(sceneLayout.xaxis.type !== 'linear' || sceneLayout.yaxis.type !== 'linear' ||
        sceneLayout.zaxis.type !== 'linear') return false;
    if(data.mode !== 'markers') return false;
    if(data.surfaceaxis !== undefined && data.surfaceaxis >= 0) return false;
    var e = ['error_x', 'error_y', 'error_z'];
    for(var k = 0; k < 3; k++) if(data[e[k]] && data[e[k]].visible) return false;
    if(data.projection) {
        var p = data.projection;
        if((p.x && p.x.show) || (p.y && p.y.show) || (p.z && p.z.show)) return false;
    }
    if(y.length < len || z.length < len) return false;
    return true;
}

function flatPositions(data, sceneLayout, scaleFactor, x, y, z, len) {
    if(!flatEligible(data, sceneLayout, x, y, z, len)) return null;

    var sx = scaleFactor[0];
    var sy = scaleFactor[1];
    var sz = scaleFactor[2];
    var out = new Float32Array(3 * len);
    // AnnZarro: the scene's bounds scan has read these arrays (every point
    // finite). Its bounds times the scale are the bounds below, the same
    // doubles: the scale is positive, so the smallest product is the product
    // of the smallest value. Only fill.
    var tb = data._typedBounds;
    if(tb && tb.x === x && tb.y === y && tb.z === z && x.length === len && sx > 0 && sy > 0 && sz > 0) {
        for(var q = 0, o = 0; q < len; q++, o += 3) {
            out[o] = x[q] * sx;
            out[o + 1] = y[q] * sy;
            out[o + 2] = z[q] * sz;
        }
        out.bounds = [
            [tb.lo[0] * sx, tb.lo[1] * sy, tb.lo[2] * sz],
            [tb.hi[0] * sx, tb.hi[1] * sy, tb.hi[2] * sz]
        ];
        out.finite = true;
        return out;
    }
    // the bounds of the finite points, from the same doubles as the per-point path
    var lo = [Infinity, Infinity, Infinity];
    var hi = [-Infinity, -Infinity, -Infinity];
    for(var i = 0; i < len; i++) {
        var a = x[i] * sx;
        var b = y[i] * sy;
        var c = z[i] * sz;
        out[3 * i] = a;
        out[3 * i + 1] = b;
        out[3 * i + 2] = c;
        if(a - a === 0 && b - b === 0 && c - c === 0) {
            if(a < lo[0]) lo[0] = a;
            if(a > hi[0]) hi[0] = a;
            if(b < lo[1]) lo[1] = b;
            if(b > hi[1]) hi[1] = b;
            if(c < lo[2]) lo[2] = c;
            if(c > hi[2]) hi[2] = c;
        }
    }
    out.bounds = [lo, hi];
    return out;
}

// AnnZarro: what says that x, y and z hold the same data as at the last
// update: the same range of the same buffers (a new view object of the same
// range is the same data) and the same layout.datarevision
function rangeOf(a) {
    return {buffer: a.buffer, offset: a.byteOffset, length: a.length};
}

function sameRange(r, a) {
    return r.buffer === a.buffer && r.offset === a.byteOffset && r.length === a.length;
}

// AnnZarro: a trace is never picked with hoverinfo 'skip', and when it has
// more points than a pick id can tell apart: gl3d writes the point index into
// 24 bits of the pick buffer, so the ids of a longer trace would name other
// points. Such a trace is drawn but cannot be hovered or clicked, and says so.
function neverPicked(data, len) {
    if(data.hoverinfo === 'skip') return true;
    if(len <= createLineWithMarkers.maxPickPoints) return false;
    Lib.warn('scatter3d trace ' + data.index + ' has ' + len + ' points; more than ' +
        createLineWithMarkers.maxPickPoints + ' cannot be told apart by hover or click, so it gets neither. ' +
        'Split the trace, or set hoverinfo to *skip*.');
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

    // AnnZarro: typed x, y and z of a markers-only trace on linear axes give
    // one flat Float32Array of positions (x, y, z per point), not one small
    // array per point; the disc path uploads it as is
    //
    // The positions of the last update are kept when the same data comes
    // again with the same scale: gl-scatter3d then keeps its position and id
    // buffers (`positionsKept`) and takes only the new colour, size and
    // opacity. It asks for the positions (`positionsMissing`) if it cannot.
    var rev = scene.fullLayout.datarevision;
    var skip = neverPicked(data, len);
    var k = self && self._flatKey;
    var kept = !sendPositions && !!k && k.n === len && k.rev === rev && k.skip === skip &&
        k.s[0] === scaleFactor[0] && k.s[1] === scaleFactor[1] && k.s[2] === scaleFactor[2] &&
        !!self.scatterPlot && !!self.scatterPlot.flatState &&
        flatEligible(data, sceneLayout, x, y, z, len) &&
        sameRange(k.x, x) && sameRange(k.y, y) && sameRange(k.z, z);
    var flat = kept ? null : flatPositions(data, sceneLayout, scaleFactor, x, y, z, len);
    if(self) {
        self._flatKey = kept ? k : flat ? {x: rangeOf(x), y: rangeOf(y), z: rangeOf(z), n: len, rev: rev, skip: skip,
            s: scaleFactor.slice()} : null;
    }
    if(kept) {
        // the flat positions a pickable trace keeps for hover; none for a trace that is never picked
        points = skip ? null : self.dataPoints;
    } else if(flat) {
        points = flat;
    } else {
        // Convert points
        for(i = 0; i < len; i++) {
            // sanitize numbers and apply transforms based on axes.type
            xc = xaxis.d2l(x[i], 0, xcalendar) * scaleFactor[0];
            yc = yaxis.d2l(y[i], 0, ycalendar) * scaleFactor[1];
            zc = zaxis.d2l(z[i], 0, zcalendar) * scaleFactor[2];

            points[i] = [xc, yc, zc];
        }
    }

    // convert text
    if((flat || kept) && !Lib.isArrayOrTypedArray(data.text)) {
        // AnnZarro: markers only, so one text for all points needs no array
        text = data.text;
    } else if(Array.isArray(data.text)) {
        text = data.text;
    } else if(Lib.isTypedArray(data.text)) {
        text = Array.from(data.text);
    } else if(data.text !== undefined) {
        text = new Array(len);
        for(i = 0; i < len; i++) text[i] = data.text;
    }

    function formatter(axName, val) {
        var ax = sceneLayout[axName];
        return Axes.tickText(ax, ax.d2l(val), true).text;
    }

    // check texttemplate
    var texttemplate = data.texttemplate;
    if(texttemplate) {
        var fullLayout = scene.fullLayout;
        var d3locale = fullLayout._d3locale;
        var isArray = Array.isArray(texttemplate);
        var N = isArray ? Math.min(texttemplate.length, len) : len;
        var txt = isArray ?
            function(i) { return texttemplate[i]; } :
            function() { return texttemplate; };

        text = new Array(N);

        for(i = 0; i < N; i++) {
            var d = {x: x[i], y: y[i], z: z[i]};
            var labels = {
                xLabel: formatter('xaxis', x[i]),
                yLabel: formatter('yaxis', y[i]),
                zLabel: formatter('zaxis', z[i])
            };
            var pointValues = {};
            appendArrayPointValue(pointValues, data, i);
            var meta = data._meta || {};
            text[i] = Lib.texttemplateString(txt(i), labels, d3locale, pointValues, d, meta);
        }
    }

    // Build object parameters
    params = {
        position: points,
        positionsKept: kept,
        skip: skip,
        mode: data.mode,
        text: text
    };

    if('line' in data) {
        params.lineColor = formatColor(line, 1, len);
        params.lineWidth = line.width;
        params.lineDashes = line.dash;
    }

    if('marker' in data) {
        var sizeFn = makeBubbleSizeFn(data);

        params.scatterColor = formatColor(marker, 1, len);
        params.scatterSize = formatParam(marker.size, len, calculateSize, 20, sizeFn);
        params.scatterMarker = formatParam(marker.symbol, len, calculateSymbol, '●');
        params.scatterLineWidth = marker.line.width;  // arrayOk === false
        params.scatterLineColor = formatColor(marker.line, 1, len);
        params.scatterAngle = 0;
    }

    if('textposition' in data) {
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
    for(i = 0; i < 3; ++i) {
        var projection = data.projection[dims[i]];
        if((params.project[i] = projection.show)) {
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
    if(Lib.isArrayOrTypedArray(color)) {
        var c = color[0];

        if(Lib.isArrayOrTypedArray(c)) color = c;

        return 'rgb(' + color.slice(0, 3).map(function(x) {
            return Math.round(x * 255);
        }) + ')';
    }

    return null;
}

function arrayToColor(colors) {
    if(!Lib.isArrayOrTypedArray(colors)) {
        return null;
    }

    if((colors.length === 4) && (typeof colors[0] === 'number')) {
        return _arrayToColor(colors);
    }

    return colors.map(_arrayToColor);
}

proto.update = function(data) {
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

    if('mode' in options) {
        this.mode = options.mode;
    }
    if('lineDashes' in options) {
        if(options.lineDashes in DASH_PATTERNS) {
            dashPattern = DASH_PATTERNS[options.lineDashes];
        }
    }

    this.color = arrayToColor(options.scatterColor) ||
                 arrayToColor(options.lineColor);

    // Save data points (AnnZarro: not the flat positions of a trace that is never picked)
    if(!options.positionsKept) {
        this.dataPoints = (Lib.isTypedArray(options.position) && options.skip) ? [] : options.position;
    }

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

    if(this.mode.indexOf('lines') !== -1) {
        if(this.linePlot) this.linePlot.update(lineOptions);
        else {
            this.linePlot = createLinePlot(lineOptions);
            this.linePlot._trace = this;
            this.scene.glplot.add(this.linePlot);
        }
    } else if(this.linePlot) {
        this.scene.glplot.remove(this.linePlot);
        this.linePlot.dispose();
        this.linePlot = null;
    }

    // N.B. marker.opacity must be a scalar for performance
    var scatterOpacity = data.opacity;
    if(data.marker && data.marker.opacity !== undefined) scatterOpacity *= data.marker.opacity;

    scatterOptions = {
        gl: this.scene.glplot.gl,
        position: options.position,
        positionsKept: options.positionsKept,
        color: options.scatterColor,
        size: options.scatterSize,
        glyph: options.scatterMarker,
        opacity: scatterOpacity,
        orthographic: true,
        markerRender: this.scene.fullSceneLayout.markerrender,
        // AnnZarro: a trace that is never picked (hoverinfo 'skip') needs no pick ids
        pick: !options.skip,
        lineWidth: options.scatterLineWidth,
        lineColor: options.scatterLineColor,
        project: options.project,
        projectScale: options.projectScale,
        projectOpacity: options.projectOpacity
    };

    if(this.mode.indexOf('markers') !== -1) {
        if(this.scatterPlot) {
            this.scatterPlot.update(scatterOptions);
            if(this.scatterPlot.positionsMissing) {
                // gl-scatter3d could not keep its buffers (another marker path): convert the positions after all
                options = convertPlotlyOptions(this.scene, data, this, true);
                this.dataPoints = (Lib.isTypedArray(options.position) && options.skip) ? [] : options.position;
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
    } else if(this.scatterPlot) {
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

    if(this.mode.indexOf('text') !== -1) {
        if(this.textMarkers) this.textMarkers.update(textOptions);
        else {
            this.textMarkers = createScatterPlot(textOptions);
            this.textMarkers._trace = this;
            this.textMarkers.highlightScale = 1;
            this.scene.glplot.add(this.textMarkers);
        }
    } else if(this.textMarkers) {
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
    if(this.errorBars) {
        if(options.errorBounds) {
            this.errorBars.update(errorOptions);
        } else {
            this.scene.glplot.remove(this.errorBars);
            this.errorBars.dispose();
            this.errorBars = null;
        }
    } else if(options.errorBounds) {
        this.errorBars = createErrorBars(errorOptions);
        this.errorBars._trace = this;
        this.scene.glplot.add(this.errorBars);
    }

    if(options.delaunayAxis >= 0) {
        var delaunayOptions = constructDelaunay(
            options.position,
            options.delaunayColor,
            options.delaunayAxis
        );
        delaunayOptions.opacity = data.opacity;

        if(this.delaunayMesh) {
            this.delaunayMesh.update(delaunayOptions);
        } else {
            delaunayOptions.gl = gl;
            this.delaunayMesh = createMesh(delaunayOptions);
            this.delaunayMesh._trace = this;
            this.scene.glplot.add(this.delaunayMesh);
        }
    } else if(this.delaunayMesh) {
        this.scene.glplot.remove(this.delaunayMesh);
        this.delaunayMesh.dispose();
        this.delaunayMesh = null;
    }
};

proto.dispose = function() {
    if(this.linePlot) {
        this.scene.glplot.remove(this.linePlot);
        this.linePlot.dispose();
    }
    if(this.scatterPlot) {
        this.scene.glplot.remove(this.scatterPlot);
        this.scatterPlot.dispose();
    }
    if(this.errorBars) {
        this.scene.glplot.remove(this.errorBars);
        this.errorBars.dispose();
    }
    if(this.textMarkers) {
        this.scene.glplot.remove(this.textMarkers);
        this.textMarkers.dispose();
    }
    if(this.delaunayMesh) {
        this.scene.glplot.remove(this.delaunayMesh);
        this.delaunayMesh.dispose();
    }
};

function createLineWithMarkers(scene, data) {
    var plot = new LineWithMarkers(scene, data.uid);
    plot.update(data);
    return plot;
}

// the points one trace can have and still be picked (ids 0 to 2^24 - 2; the last id means none)
createLineWithMarkers.maxPickPoints = 16777215;

module.exports = createLineWithMarkers;
