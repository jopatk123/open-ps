import { CompositeCommand } from '../document/history/Command';
import { SetSelectionCommand } from '../document/history/commands/SetSelectionCommand';
import { insertLayerAboveCommand } from '../document/ops/insertLayer';
import type { Point } from '../lib/geometry';
import { openImageFile, importErrorMessage } from './importDocuments';
import { useUiStore } from './stores/ui';
import type { useWorkspaceStore } from './stores/workspace';
import { S } from './strings';
export async function placeImage(
  store: ReturnType<typeof useWorkspaceStore>,
  file: File,
  point: Point,
) {
  const doc = store.activeDocument();
  if (!doc) return;
  const revision = doc.history.revision;
  const ui = useUiStore();
  try {
    const source = await openImageFile(file, S.layers.background);
    if (
      doc !== store.activeDocument() ||
      revision !== doc.history.revision ||
      store.toolSession ||
      ui.isModalOpen
    ) {
      ui.showToast(S.workbench.placeCanceled);
      return;
    }
    const layer = source.activeLayer!;
    layer.name = source.name;
    layer.x = Math.round(point.x - source.width / 2);
    layer.y = Math.round(point.y - source.height / 2);
    const label = S.workbench.place;
    const add = insertLayerAboveCommand(doc, { layer, numberDelta: 0, label });
    doc.execute(
      doc.selection
        ? new CompositeCommand(label, [
            new SetSelectionCommand({ before: doc.selection, after: null, label }),
            add,
          ])
        : add,
    );
    store.beginFreeTransform();
  } catch (error) {
    ui.showToast(importErrorMessage(error, file.name));
  }
}
