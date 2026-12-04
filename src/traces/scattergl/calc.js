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
var FP_SAFE = require('../../constants/numerical').FP_SAFE;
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
    // are given to regl-scatter2d as they are (`positions: {x, y}`): calc
    // builds no positions, and views of one buffer share one GPU buffer
    var xy = xyPositions(gd, trace, xa, ya, x, y, len);
    var positions = xy;
    var _ids;
    if(!xy) {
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

        if(xa.type === 'log') {
            for(i = 0; i < len2; i += 2) {
                positions[i] = xa.c2l(positions[i]);
            }
        }
        if(ya.type === 'log') {
            for(i = 1; i < len2; i += 2) {
                positions[i] = ya.c2l(positions[i]);
            }
        }
    }

    // we don't build a tree for log axes since it takes long to convert log2px
    // and it is also
    if(hasTooManyPoints && (xa.type !== 'log' && ya.type !== 'log')) {
        // FIXME: delegate this to webworker
        // AnnZarro: the tree serves hover alone. A graph or trace without
        // hover builds it when something first reads it (never, as a rule)
        var makeTree = function() {
            return cluster(xy ? interleaved(x, y, len) : positions);
        };
        if(fullLayout.hovermode === false || trace.hoverinfo === 'skip') {
            lazyProp(stash, 'tree', makeTree);
        } else {
            stash.tree = makeTree();
        }
    } else if(xy) {
        lazyProp(stash, 'ids', function() {
            var ids = new Uint32Array(len);
            for(var k = 0; k < len; k++) ids[k] = k;
            return ids;
        });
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
    // AnnZarro: the extremes of {x, y} arrays are found once per array (and
    // datarevision), not at every calc (a restyle or a reorder recalculates
    // every trace)
    if(xy && !Array.isArray(ppad)) {
        calcAxisExpansion(gd, trace, xa, ya, extremesOf(x, len, xy.rev), extremesOf(y, len, xy.rev), ppad);
    } else {
        calcAxisExpansion(gd, trace, xa, ya, x, y, ppad);
    }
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
    // AnnZarro: no calc positions for {x, y} traces (nothing reads them: fills and lines are not eligible)
    if(!xy) stash.positions = positions;
    scene.count++;

    return [{x: false, y: false, t: stash, trace: trace}];
};

// AnnZarro: a trace drawn as markers alone on linear axes whose x and y are
// Float32Arrays needs no calc positions: regl-scatter2d uploads x and y
// themselves. `rev` (layout.datarevision) says when the same arrays hold new
// values.
function xyPositions(gd, trace, xa, ya, x, y, len) {
    if(!isFloat32(x) || !isFloat32(y)) return null;
    if(xa.type !== 'linear' || ya.type !== 'linear') return null;
    if(trace.xperiodalignment || trace.yperiodalignment) return null;
    if(trace.mode !== 'markers') return null;
    if(trace.fill && trace.fill !== 'none') return null;
    if((trace.error_x && trace.error_x.visible) || (trace.error_y && trace.error_y.visible)) return null;
    if(x.length < len || y.length < len) return null;
    return {x: x, y: y, count: len, rev: gd.layout && gd.layout.datarevision};
}

// AnnZarro: [min, max] of the first len values as findExtremes takes them
// (finite values only), kept with the array
var extremesCache = typeof WeakMap === 'function' ? new WeakMap() : null;

function extremesOf(v, len, rev) {
    // keyed by the bytes (buffer, offset, length) and the datarevision, so
    // new views of the same data are not scanned again
    var byBuffer = extremesCache && extremesCache.get(v.buffer);
    if(!byBuffer || byBuffer.rev !== rev) {
        byBuffer = {rev: rev, ext: {}};
        if(extremesCache) extremesCache.set(v.buffer, byBuffer);
    }
    var key = v.byteOffset + ':' + len;
    var ext = byBuffer.ext[key];
    if(ext) return ext;
    var min = Infinity;
    var max = -Infinity;
    for(var i = 0; i < len; i++) {
        var vi = v[i];
        if(vi < min && vi > -FP_SAFE) min = vi;
        if(vi > max && vi < FP_SAFE) max = vi;
    }
    ext = byBuffer.ext[key] = [min, max];
    return ext;
}

// also an array of another window (instanceof fails there)
function isFloat32(v) {
    return Object.prototype.toString.call(v) === '[object Float32Array]';
}

function interleaved(x, y, len) {
    var positions = new Float64Array(len * 2);
    for(var i = 0; i < len; i++) {
        positions[i * 2] = x[i];
        positions[i * 2 + 1] = y[i];
    }
    return positions;
}

// AnnZarro: a stash value made when something first reads it
function lazyProp(stash, key, make) {
    var v;
    Object.defineProperty(stash, key, {
        configurable: true,
        enumerable: true,
        get: function() {
            if(v === undefined) v = make();
            return v;
        },
        set: function(nv) { v = nv; }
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
