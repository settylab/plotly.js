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
const FP_SAFE = require('../../constants/numerical').FP_SAFE;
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

    // regl-scatter2d uploads Float32Array x and y without a copy, so calc builds no positions for them
    const xy = xyPositions(gd, trace, xa, ya, x, y, len);
    let positions = xy;
    let _ids;
    if (!xy) {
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
        // Only hover reads the tree. Without hover, the first read builds the tree.
        const makeTree = () => cluster(xy ? interleaved(x, y, len) : positions);
        if (fullLayout.hovermode === false || trace.hoverinfo === 'skip') {
            lazyProp(stash, 'tree', makeTree);
        } else {
            stash.tree = makeTree();
        }
    } else if (xy) {
        lazyProp(stash, 'ids', () => {
            const ids = new Uint32Array(len);
            for (let k = 0; k < len; k++) ids[k] = k;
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
    // A restyle recalculates every trace, so the extremes of Float32Array data come from a cache
    if (xy && !Array.isArray(ppad)) {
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
    if (!xy) stash.positions = positions;
    scene.count++;

    return [{x: false, y: false, t: stash, trace: trace}];
};

/**
 * Get the positions of a trace that regl-scatter2d can upload without a copy.
 *
 * @param gd - the graph div
 * @param trace - the full trace
 * @param xa - the full x axis
 * @param ya - the full y axis
 * @param x - the calc x values
 * @param y - the calc y values
 * @param len - the number of points
 * @returns `{x, y, count, rev}` for a markers-only trace on linear axes with Float32Array x and y, else null.
 *   `rev` is `layout.datarevision`. The same buffer range with the same `rev` is the same data.
 */
function xyPositions(gd, trace, xa, ya, x, y, len) {
    if (!isFloat32Array(x) || !isFloat32Array(y)) return null;
    if (xa.type !== 'linear' || ya.type !== 'linear') return null;
    if (trace.xperiodalignment || trace.yperiodalignment) return null;
    if (trace.mode !== 'markers') return null;
    if (trace.fill && trace.fill !== 'none') return null;
    if (trace.error_x?.visible || trace.error_y?.visible) return null;
    if (x.length < len || y.length < len) return null;
    return { x, y, count: len, rev: gd.layout?.datarevision };
}

const extremesCache = new WeakMap();

/**
 * Get the finite extremes of a Float32Array. The function scans the array one time per buffer range and `rev`.
 *
 * @param v - the Float32Array
 * @param len - the number of values to read
 * @param rev - the revision of the data (`layout.datarevision`)
 * @returns `[min, max]`, with the limits that `findExtremes` applies
 */
function extremesOf(v, len, rev) {
    let byBuffer = extremesCache.get(v.buffer);
    if (!byBuffer || byBuffer.rev !== rev) {
        byBuffer = { rev, extremes: {} };
        extremesCache.set(v.buffer, byBuffer);
    }
    const key = `${v.byteOffset}:${len}`;
    let extremes = byBuffer.extremes[key];
    if (extremes) return extremes;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < len; i++) {
        const vi = v[i];
        if (vi < min && vi > -FP_SAFE) min = vi;
        if (vi > max && vi < FP_SAFE) max = vi;
    }
    extremes = byBuffer.extremes[key] = [min, max];
    return extremes;
}

// `instanceof` fails for an array from another window
function isFloat32Array(v) {
    return Object.prototype.toString.call(v) === '[object Float32Array]';
}

function interleaved(x, y, len) {
    const positions = new Float64Array(len * 2);
    for (let i = 0; i < len; i++) {
        positions[i * 2] = x[i];
        positions[i * 2 + 1] = y[i];
    }
    return positions;
}

/**
 * Define a property that computes its value at the first read.
 *
 * @param stash - the object that gets the property
 * @param key - the property name
 * @param make - the function that returns the value
 */
function lazyProp(stash, key, make) {
    let value;
    Object.defineProperty(stash, key, {
        configurable: true,
        enumerable: true,
        get: () => {
            if (value === undefined) value = make();
            return value;
        },
        set: (newValue) => {
            value = newValue;
        }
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
