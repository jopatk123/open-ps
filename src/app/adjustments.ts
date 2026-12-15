import { CompositeCommand } from '../document/history/Command';
import { SetSelectionCommand } from '../document/history/commands/SetSelectionCommand';
import { AdjustmentPreview } from '../canvas/AdjustmentPreview';
import { Layer } from '../document/Layer';
import { setGroupFocus } from '../document/groupSession';
import { setLayerSelection } from '../document/layerSelection';
import { insertLayerAboveCommand } from '../document/ops/insertLayer';
import { projectSelectionToMask } from '../document/ops/layerMask';
import {
  defaults,
  names,
  validAdjustment,
  type Adjustment,
  type Kind,
} from '../lib/adjustments/model';
import type { WorkspaceHost } from './workspaceHost';

export function createAdjustment(store: WorkspaceHost, kind: Kind) {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc) return;
  const title = names[kind];
  let n = 1;
  while (doc.layers.some((l) => l.name === title + ' ' + n)) n++;
  const layer = new Layer({
    name: title + ' ' + n,
    width: doc.width,
    height: doc.height,
    adjustment: defaults(kind),
  });
  if (doc.selection) layer.mask = projectSelectionToMask(layer, doc.selection);
  const label = '新建' + title + '调整图层';
  const insert = insertLayerAboveCommand(doc, { layer, label, numberDelta: 0 });
  doc.execute(
    doc.selection
      ? new CompositeCommand(label, [
          insert,
          new SetSelectionCommand({ before: doc.selection, after: null, label }),
        ])
      : insert,
  );
  setGroupFocus(doc, null);
  setLayerSelection(doc, [layer.id], layer.id);
  store.replaceSummary(doc.id);
}

export function adjustmentHistogram(store: WorkspaceHost, channel: number) {
  const doc = store.activeDocument();
  return doc?.activeLayer?.adjustment ? new AdjustmentPreview(doc, 150000).histogram(channel) : [];
}

export function previewAdjustment(store: WorkspaceHost, value: Adjustment | null) {
  const doc = store.activeDocument();
  const view = doc && store.views.get(doc.id);
  if (!doc || !view) return;
  if (!value) {
    if (!view.adjustmentPreview) return;
    view.adjustmentPreview = null;
  } else {
    if (!doc.activeLayer?.adjustment || doc.activeLayer.locked) return;
    if (
      !view.adjustmentPreview ||
      view.adjustmentPreview.target.id !== doc.activeLayerId ||
      view.adjustmentPreview.revision !== doc.history.revision
    )
      view.adjustmentPreview = new AdjustmentPreview(doc);
    view.adjustmentPreview.render(value);
  }
  store.viewEpoch++;
}

export function setAdjustment(store: WorkspaceHost, value: Adjustment) {
  previewAdjustment(store, null);
  const doc = store.activeDocument(),
    layer = doc?.activeLayer;
  const before = layer?.adjustment;
  if (
    !doc ||
    !layer ||
    layer.locked ||
    !before ||
    before.kind !== value.kind ||
    !validAdjustment(value)
  )
    return;
  const after = structuredClone(value);
  const old = JSON.stringify(before),
    next = JSON.stringify(after);
  if (old === next) return;
  doc.execute({
    label:
      before.clipped !== after.clipped
        ? after.clipped
          ? '创建剪贴蒙版'
          : '释放剪贴蒙版'
        : '调整' + names[value.kind],
    byteSize: 128 + (old.length + next.length) * 2,
    apply() {
      layer.adjustment = after;
    },
    revert() {
      layer.adjustment = before;
    },
  });
}
