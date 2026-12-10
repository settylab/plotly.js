import type { AttributeMap } from '../../types/lib/attributes';

/**
 * Layout attributes of the scattergl level of detail.
 * Consumer-facing types are generated from the schema by generate_schema_types.mjs.
 */
const attributes = {
    lod: {
        minpoints: {
            valType: 'number',
            min: 0,
            dflt: 0,
            editType: 'none',
            description: [
                'Sets the number of visible scattergl points from which a draw shows a preview first.',
                'A preview draws every k-th point of every trace.',
                'The full picture follows when no draw request came for `settle` milliseconds.',
                '0 turns the preview off.',
                'Applies to a graph where the scattergl markers of one subplot are the only WebGL traces.',
                'The graph emits `plotly_lod` when the state changes.'
            ].join(' ')
        },
        budget: {
            valType: 'number',
            min: 1,
            dflt: 2500000,
            editType: 'none',
            description: [
                'Sets the largest number of points in a preview.',
                'The stride k is the smallest power of two, from 2 to `maxstride`,',
                'that brings the visible points within this number.'
            ].join(' ')
        },
        maxstride: {
            valType: 'integer',
            min: 2,
            dflt: 64,
            editType: 'none',
            description: 'Sets the largest stride of a preview.'
        },
        settle: {
            valType: 'number',
            min: 0,
            dflt: 150,
            editType: 'none',
            description: 'Sets the time in milliseconds between the last draw request and the full picture.'
        },
        slice: {
            valType: 'number',
            min: 0,
            dflt: 5000000,
            editType: 'none',
            description: [
                'Sets the number of points in one part of the full picture.',
                'The plot draws the next part when the GPU finished the part before.',
                'Thus a draw request between two parts does not wait for the full picture.',
                '0 draws the full picture in one part.'
            ].join(' ')
        },
        edits: {
            valType: 'enumerated',
            values: ['hold', 'preview'] as const,
            dflt: 'hold',
            editType: 'none',
            description: [
                'Determines the picture during an edit of a fully drawn plot',
                'that keeps the axis ranges, the plot area and the size.',
                '*hold* keeps the previous full picture until the new full picture is ready.',
                '*preview* shows a preview first, as a pan does.',
                'Use *preview* for edits in quick succession, for example from a slider.'
            ].join(' ')
        },
        editType: 'none'
    }
} as const satisfies AttributeMap;

export default attributes;
