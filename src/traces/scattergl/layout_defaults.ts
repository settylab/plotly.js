import Lib from '../../lib';
import layoutAttributes from './layout_attributes';

/**
 * Supply the `lod` container of the layout.
 * A layout without `lod` gets no `lod` container.
 *
 * @param layoutIn - the user-supplied layout
 * @param layoutOut - the full layout to write into
 */
export default function supplyLayoutDefaults(layoutIn: any, layoutOut: any) {
    if (!Lib.isPlainObject(layoutIn.lod)) return;

    const coerce = (attr: string) => Lib.coerce(layoutIn, layoutOut, layoutAttributes, attr);

    if (coerce('lod.minpoints')) {
        coerce('lod.budget');
        coerce('lod.maxstride');
        coerce('lod.settle');
        coerce('lod.slice');
        coerce('lod.edits');
    }
}
