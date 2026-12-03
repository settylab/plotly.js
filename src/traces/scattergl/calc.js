'use strict';

var cluster = require('@plotly/point-cluster');

var Lib = require('../../lib');
var AxisIDs = require('../../plots/cartesian/axis_ids');
var findExtremes = require('../../plots/cartesian/autorange').findExtremes;
var alignPeriod = require('../../plots/cartesian/align_period');

var scatterCalc = require('../scatter/calc');
var calcMarkerSize = scatterCalc.calcMarkerSize;
var calcAxisExpansion = scatterCalc.calcAxisExpansion;
var setFirstScatter = scatterCalc.setFirstScatter;
var calcColorscale = require('../scatter/colorscale_calc');
var convert = require('./convert');
var sceneUpdate = require('./scene_update');

var BADNUM = require('../../constants/numerical').BADNUM;
var TOO_MANY_POINTS = require('./constants').TOO_MANY_POINTS;

module.exports = function calc(gd, trace) {
    var fullLayout = gd._fullLayout;
    var xa = trace._xA = AxisIDs.getFromId(gd, trace.xaxis, 'x');
    var ya = trace._yA = AxisIDs.getFromId(gd, trace.yaxis, 'y');

    var subplot = fullLayout._plots[trace.xaxis + trace.yaxis];
    var len = trace._length;
    var hasTooManyPoints = len >= TOO_MANY_POINTS;
    var len2 = len * 2;
    var stash = {};
    var i;

    var origX = xa.makeCalcdata(trace, 'x');
    var origY = ya.makeCalcdata(trace, 'y');
    var xObj = alignPeriod(trace, xa, 'x', origX);
    var yObj = alignPeriod(trace, ya, 'y', origY);
    var x = xObj.vals;
    var y = yObj.vals;
    trace._x = x;
    trace._y = y;

    if(trace.xperiodalignment) {
        trace._origX = origX;
        trace._xStarts = xObj.starts;
        trace._xEnds = xObj.ends;
    }
    if(trace.yperiodalignment) {
        trace._origY = origY;
        trace._yStarts = yObj.starts;
        trace._yEnds = yObj.ends;
    }

    // AnnZarro: Float32Array x and y of a markers-only trace on linear axes
    // give Float32Array positions (8 B a point, uploaded as is: no fract32
    // half), reused while the trace keeps the same x and y arrays
    var typed = float32Positions(gd, trace, xa, ya, x, y, len);
    var positions = typed;
    var _ids;
    if(!typed) {
        // we need hi-precision for scatter2d,
        // regl-scatter2d uses NaNs for bad/missing values
        positions = new Array(len2);
        _ids = new Array(len);
        for(i = 0; i < len; i++) {
            positions[i * 2] = x[i] === BADNUM ? NaN : x[i];
            positions[i * 2 + 1] = y[i] === BADNUM ? NaN : y[i];
            // Pre-compute ids.
            _ids[i] = i;
        }
    }

    if(typed) {
        // positions are on linear axes: nothing to convert
    } else if(xa.type === 'log') {
        for(i = 0; i < len2; i += 2) {
            positions[i] = xa.c2l(positions[i]);
        }
    }
    if(ya.type === 'log') {
        for(i = 1; i < len2; i += 2) {
            positions[i] = ya.c2l(positions[i]);
        }
    }

    // we don't build a tree for log axes since it takes long to convert log2px
    // and it is also
    if(hasTooManyPoints && (xa.type !== 'log' && ya.type !== 'log')) {
        // FIXME: delegate this to webworker
        stash.tree = cluster(positions);
    } else if(typed) {
        lazyIds(stash, len);
    } else {
        stash.ids = _ids;
    }

    // create scene options and scene
    calcColorscale(gd, trace);
    var opts = sceneOptions(gd, subplot, trace, positions, x, y);
    var scene = sceneUpdate(gd, subplot);

    // Reuse SVG scatter axis expansion routine.
    // For graphs with very large number of points and array marker.size,
    // use average marker size instead to speed things up.
    setFirstScatter(fullLayout, trace);
    var ppad;
    if(!hasTooManyPoints) {
        ppad = calcMarkerSize(trace, len);
    } else if(opts.marker) {
        ppad = opts.marker.sizeAvg || Math.max(opts.marker.size, 3);
    }
    calcAxisExpansion(gd, trace, xa, ya, x, y, ppad);
    if(opts.errorX) expandForErrorBars(trace, xa, opts.errorX);
    if(opts.errorY) expandForErrorBars(trace, ya, opts.errorY);

    // set flags to create scene renderers
    if(opts.fill && !scene.fill2d) scene.fill2d = true;
    if(opts.marker && !scene.scatter2d) scene.scatter2d = true;
    if(opts.line && !scene.line2d) scene.line2d = true;
    if((opts.errorX || opts.errorY) && !scene.error2d) scene.error2d = true;
    if(opts.text && !scene.glText) scene.glText = true;
    if(opts.marker) opts.marker.snap = len;

    scene.lineOptions.push(opts.line);
    scene.errorXOptions.push(opts.errorX);
    scene.errorYOptions.push(opts.errorY);
    scene.fillOptions.push(opts.fill);
    scene.markerOptions.push(opts.marker);
    scene.markerSelectedOptions.push(opts.markerSel);
    scene.markerUnselectedOptions.push(opts.markerUnsel);
    scene.textOptions.push(opts.text);
    scene.textSelectedOptions.push(opts.textSel);
    scene.textUnselectedOptions.push(opts.textUnsel);
    scene.selectBatch.push([]);
    scene.unselectBatch.push([]);

    stash._scene = scene;
    stash.index = scene.count;
    stash.x = x;
    stash.y = y;
    stash.positions = positions;
    scene.count++;

    return [{x: false, y: false, t: stash, trace: trace}];
};

// AnnZarro: Float32 positions for a trace drawn as markers alone on linear
// axes whose x and y are Float32Arrays (the values are float32 already, so
// nothing is lost). They are cached on the x array: the same x and y arrays
// (and datarevision) give the same positions object, so regl-scatter2d sees
// positions it already has and uploads nothing (a moveTraces or a restyle).
var positionCache = typeof WeakMap === 'function' ? new WeakMap() : null;

function float32Positions(gd, trace, xa, ya, x, y, len) {
    if(!(x instanceof Float32Array) || !(y instanceof Float32Array)) return null;
    if(xa.type !== 'linear' || ya.type !== 'linear') return null;
    if(trace.xperiodalignment || trace.yperiodalignment) return null;
    if(trace.mode !== 'markers') return null;
    if(trace.fill && trace.fill !== 'none') return null;
    if((trace.error_x && trace.error_x.visible) || (trace.error_y && trace.error_y.visible)) return null;
    if(x.length < len || y.length < len) return null;

    var rev = gd.layout && gd.layout.datarevision;
    var hit = positionCache && positionCache.get(x);
    if(hit && hit.y === y && hit.len === len && hit.rev === rev) return hit.positions;

    var positions = new Float32Array(len * 2);
    for(var i = 0; i < len; i++) {
        positions[i * 2] = x[i];
        positions[i * 2 + 1] = y[i];
    }
    if(positionCache) positionCache.set(x, {y: y, len: len, rev: rev, positions: positions});
    return positions;
}

// AnnZarro: point ids (0 to n-1) are made when something reads them (hover),
// as a Uint32Array outside the JS heap; a graph without hover never does
function lazyIds(stash, len) {
    var ids;
    Object.defineProperty(stash, 'ids', {
        configurable: true,
        enumerable: true,
        get: function() {
            if(!ids) {
                ids = new Uint32Array(len);
                for(var i = 0; i < len; i++) ids[i] = i;
            }
            return ids;
        },
        set: function(v) { ids = v; }
    });
}

function expandForErrorBars(trace, ax, opts) {
    var extremes = trace._extremes[ax._id];
    var errExt = findExtremes(ax, opts._bnds, {padded: true});
    extremes.min = extremes.min.concat(errExt.min);
    extremes.max = extremes.max.concat(errExt.max);
}

function sceneOptions(gd, subplot, trace, positions, x, y) {
    var opts = convert.style(gd, trace);

    if(opts.marker) {
        opts.marker.positions = positions;
    }

    if(opts.line && positions.length > 1) {
        Lib.extendFlat(
            opts.line,
            convert.linePositions(gd, trace, positions)
        );
    }

    if(opts.errorX || opts.errorY) {
        var errors = convert.errorBarPositions(gd, trace, positions, x, y);

        if(opts.errorX) {
            Lib.extendFlat(opts.errorX, errors.x);
        }
        if(opts.errorY) {
            Lib.extendFlat(opts.errorY, errors.y);
        }
    }

    if(opts.text) {
        Lib.extendFlat(
            opts.text,
            {positions: positions},
            convert.textPosition(gd, trace, opts.text, opts.marker)
        );
        Lib.extendFlat(
            opts.textSel,
            {positions: positions},
            convert.textPosition(gd, trace, opts.text, opts.markerSel)
        );
        Lib.extendFlat(
            opts.textUnsel,
            {positions: positions},
            convert.textPosition(gd, trace, opts.text, opts.markerUnsel)
        );
    }

    return opts;
}
