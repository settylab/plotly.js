'use strict';

// AnnZarro: level of detail at draw time for a scattergl scene (ANNZARRO_CHANGES.md)
module.exports = {
    lod: {
        minpoints: {
            valType: 'number',
            min: 0,
            dflt: 0,
            editType: 'none',
            description: [
                'The number of visible scattergl points from which a draw shows a preview first:',
                'every k-th point of every trace, and all points once nothing has asked for a draw',
                'for `settle` milliseconds. 0 turns it off: every draw draws every point.',
                'Only for a graph whose WebGL traces are the scattergl markers of one subplot.',
                'The graph emits `plotly_lod` when the state changes.'
            ].join(' ')
        },
        budget: {
            valType: 'number',
            min: 1,
            dflt: 2500000,
            editType: 'none',
            description: [
                'The points a preview draws at most. The stride k is the smallest power of two,',
                'at least 2 and at most `maxstride`, that brings the visible points within it.'
            ].join(' ')
        },
        maxstride: {
            valType: 'integer',
            min: 2,
            dflt: 64,
            editType: 'none',
            description: 'The largest stride of a preview.'
        },
        settle: {
            valType: 'number',
            min: 0,
            dflt: 150,
            editType: 'none',
            description: 'How long after the last draw request the full picture is drawn, in milliseconds.'
        },
        slice: {
            valType: 'number',
            min: 0,
            dflt: 5000000,
            editType: 'none',
            description: [
                'The points of one part of the full picture. The full picture is drawn in parts,',
                'each when the GPU has finished the one before, so that a draw request in between',
                'does not wait for the whole of it. 0 draws it in one part.'
            ].join(' ')
        },
        edits: {
            valType: 'enumerated',
            values: ['hold', 'preview'],
            dflt: 'hold',
            editType: 'none',
            description: [
                'What an edit of a fully drawn plot shows until its full picture is drawn, when the ranges,',
                'the plot area and the size stay as they are.',
                '*hold* keeps the previous full picture on screen and draws the new one at once, in one draw',
                '(`plotly_lod` state *stale*).',
                '*preview* shows a preview first, as a drag does: for edits that follow each other closely,',
                'as while a slider is dragged.'
            ].join(' ')
        },
        editType: 'none'
    }
};
