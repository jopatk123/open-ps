import type { Document } from '../document/Document';
import { Layer } from '../document/Layer';
import { PixelPatchCommand } from '../document/history/commands/PixelPatchCommand';
import { insertLayerAboveCommand } from '../document/ops/insertLayer';
import { readPixels, writePixels } from '../document/surface';
import type { FillPatch } from './contentAwareFill';
import { S } from './strings';
export function commitFillLayer(doc: Document, patch: FillPatch, previous?: Layer) {
  const { rect, after } = patch;
  if (previous) {
    const before = readPixels(previous.surface, {
      x: 0,
      y: 0,
      width: rect.width,
      height: rect.height,
    });
    doc.execute(
      new PixelPatchCommand({
        layerId: previous.id,
        rect,
        before,
        after,
        label: S.workbench.again,
      }),
    );
    return previous;
  }
  const label = S.commands['edit.contentAwareFill'];
  const layer = new Layer({ ...rect, name: label });
  writePixels(layer.surface, after, 0, 0);
  doc.execute(insertLayerAboveCommand(doc, { layer, label, numberDelta: 0 }));
  return layer;
}
