'use strict';

var gl3dAxisAttrs = require('./axis_attributes');
var domainAttrs = require('../../domain').attributes;
var extendFlat = require('../../../lib/extend').extendFlat;
var counterRegex = require('../../../lib').counterRegex;

function makeCameraVector(x, y, z) {
    return {
        x: {
            valType: 'number',
            dflt: x,
            editType: 'camera'
        },
        y: {
            valType: 'number',
            dflt: y,
            editType: 'camera'
        },
        z: {
            valType: 'number',
            dflt: z,
            editType: 'camera'
        },
        editType: 'camera'
    };
}

module.exports = {
    _arrayAttrRegexps: [counterRegex('scene', '.annotations', true)],

    bgcolor: {
        valType: 'color',
        dflt: 'rgba(0,0,0,0)',
        editType: 'plot'
    },
    camera: {
        up: extendFlat(makeCameraVector(0, 0, 1), {
            description: [
                'Sets the (x,y,z) components of the \'up\' camera vector.',
                'This vector determines the up direction of this scene',
                'with respect to the page.',
                'The default is *{x: 0, y: 0, z: 1}* which means that',
                'the z axis points up.'
            ].join(' ')
        }),
        center: extendFlat(makeCameraVector(0, 0, 0), {
            description: [
                'Sets the (x,y,z) components of the \'center\' camera vector',
                'This vector determines the translation (x,y,z) space',
                'about the center of this scene.',
                'By default, there is no such translation.'
            ].join(' ')
        }),
        eye: extendFlat(makeCameraVector(1.25, 1.25, 1.25), {
            description: [
                'Sets the (x,y,z) components of the \'eye\' camera vector.',
                'This vector determines the view point about the origin',
                'of this scene.'
            ].join(' ')
        }),
        projection: {
            type: {
                valType: 'enumerated',
                values: ['perspective', 'orthographic'],
                dflt: 'perspective',
                editType: 'calc',
                description: [
                    'Sets the projection type. The projection type could be',
                    'either *perspective* or *orthographic*. The default is',
                    '*perspective*.'
                ].join(' ')
            },
            editType: 'calc'
        },
        editType: 'camera'
    },
    domain: domainAttrs({name: 'scene', editType: 'plot'}),
    aspectmode: {
        valType: 'enumerated',
        values: ['auto', 'cube', 'data', 'manual'],
        dflt: 'auto',
        editType: 'plot',
        impliedEdits: {
            'aspectratio.x': undefined,
            'aspectratio.y': undefined,
            'aspectratio.z': undefined
        },
        description: [
            'If *cube*, this scene\'s axes are drawn as a cube,',
            'regardless of the axes\' ranges.',

            'If *data*, this scene\'s axes are drawn',
            'in proportion with the axes\' ranges.',

            'If *manual*, this scene\'s axes are drawn',
            'in proportion with the input of *aspectratio*',
            '(the default behavior if *aspectratio* is provided).',

            'If *auto*, this scene\'s axes are drawn',
            'using the results of *data* except when one axis',
            'is more than four times the size of the two others,',
            'where in that case the results of *cube* are used.'
        ].join(' ')
    },
    aspectratio: { // must be positive (0's are coerced to 1)
        x: {
            valType: 'number',
            min: 0,
            editType: 'plot',
            impliedEdits: {'^aspectmode': 'manual'}
        },
        y: {
            valType: 'number',
            min: 0,
            editType: 'plot',
            impliedEdits: {'^aspectmode': 'manual'}
        },
        z: {
            valType: 'number',
            min: 0,
            editType: 'plot',
            impliedEdits: {'^aspectmode': 'manual'}
        },
        editType: 'plot',
        impliedEdits: {aspectmode: 'manual'},
        description: [
            'Sets this scene\'s axis aspectratio.'
        ].join(' ')
    },

    xaxis: gl3dAxisAttrs,
    yaxis: gl3dAxisAttrs,
    zaxis: gl3dAxisAttrs,

    markerrender: {
        valType: 'enumerated',
        values: ['glyph', 'disc', 'auto'],
        dflt: 'glyph',
        editType: 'plot',
        description: [
            'Sets how circle markers of *scatter3d* traces are drawn.',
            'The symbols *circle* and *circle-open* have two forms.',
            '*glyph* draws each marker as a mesh of 60 to 104 vertices. This is the default.',
            '*disc* draws each marker as one round point sprite. It needs far less memory and draws faster.',
            'The edge of a disc differs from the edge of a glyph by about one pixel.',
            'A marker with another symbol, a projection on the axes, or a size above the point size limit of the GPU is drawn as a glyph.',
            '*auto* is currently the same as *disc*.'
        ].join(' ')
    },
    datascale: {
        valType: 'enumerated',
        values: ['visible', 'all'],
        dflt: 'visible',
        editType: 'plot',
        description: [
            'Determines which traces set the scale that the data of this scene is drawn at.',
            'With *visible*, hiding or showing a trace that changes the extent of the data',
            'changes the scale, and the positions of every trace are converted and uploaded again.',
            'With *all*, traces that are hidden with `visible: *legendonly*` count as well,',
            'so hiding and showing them leaves the positions of the other traces as they are.'
        ].join(' ')
    },
    dragmode: {
        valType: 'enumerated',
        values: ['orbit', 'turntable', 'zoom', 'pan', false],
        editType: 'plot',
        description: [
            'Determines the mode of drag interactions for this scene.'
        ].join(' ')
    },
    hovermode: {
        valType: 'enumerated',
        values: ['closest', false],
        dflt: 'closest',
        editType: 'modebar',
        description: [
            'Determines the mode of hover interactions for this scene.'
        ].join(' ')
    },
    oit: {
        valType: 'enumerated',
        values: ['off', 'auto'],
        dflt: 'off',
        editType: 'plot',
        description: [
            'Determines how translucent `scatter3d` markers blend.',
            'With *off*, the markers blend in draw order.',
            'The picture then depends on the order of the traces and of the points.',
            'With *auto*, the markers blend by depth and the draw order has no effect.',
            'This uses extra render passes and float render targets.',
            'The targets need memory in proportion to the size of the plot.',
            'If the graphics hardware lacks a feature, plotly.js falls back to *off*.',
            'The scene reports the result in `getOITStatus()` and in the `plotly_oitstatus` event.'
        ].join(' ')
    },
    lod: {
        minpoints: {
            valType: 'number',
            min: 0,
            dflt: 0,
            editType: 'plot',
            description: [
                'Sets the number of `scatter3d` disc markers from which a camera move shows a preview.',
                'A preview draws every k-th marker of every trace and no pick pass.',
                'The scene draws every marker again `settle` milliseconds after the last camera move.',
                '0 turns the preview off.',
                'The graph emits `plotly_lod` when the state changes.'
            ].join(' ')
        },
        budget: {
            valType: 'number',
            min: 1,
            dflt: 2500000,
            editType: 'plot',
            description: [
                'Sets the largest number of markers in a preview.',
                'The stride k is the smallest power of two, from 2 to `maxstride`,',
                'that brings the markers within this number.'
            ].join(' ')
        },
        maxstride: {
            valType: 'integer',
            min: 2,
            dflt: 64,
            editType: 'plot',
            description: 'Sets the largest stride of a preview.'
        },
        settle: {
            valType: 'number',
            min: 0,
            dflt: 150,
            editType: 'plot',
            description: 'Sets the time in milliseconds between the last camera move and the full picture.'
        },
        editType: 'plot'
    },
    uirevision: {
        valType: 'any',
        editType: 'none',
        description: [
            'Controls persistence of user-driven changes in camera attributes.',
            'Defaults to `layout.uirevision`.'
        ].join(' ')
    },
    editType: 'plot',
};
