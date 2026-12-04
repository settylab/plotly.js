'use strict';

var Lib = require('../../lib');

var layoutAttributes = require('./layout_attributes');

// AnnZarro: `lod` is only supplied when the graph sets it, so a graph without it is as before
module.exports = function(layoutIn, layoutOut) {
    if(!Lib.isPlainObject(layoutIn.lod)) return;

    function coerce(attr, dflt) {
        return Lib.coerce(layoutIn, layoutOut, layoutAttributes, attr, dflt);
    }

    if(coerce('lod.minpoints')) {
        coerce('lod.budget');
        coerce('lod.maxstride');
        coerce('lod.settle');
        coerce('lod.slice');
        coerce('lod.edits');
    }
};
