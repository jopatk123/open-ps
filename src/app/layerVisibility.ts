import type { Document } from '../document/Document';
import { CompositeCommand, type Command } from '../document/history/Command';
import { SetGroupsCommand } from '../document/history/commands/SetGroupsCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../document/history/commands/SetLayerPropsCommand';
import { S } from './strings';
import type { WorkspaceHost } from './workspaceHost';

function snapshot(doc: Document) {
  return new Map([...doc.layers, ...doc.groups].map((item) => [item.id, item.visible]));
}
type Visibility = ReturnType<typeof snapshot>;
const solo = new WeakMap<Document, { id: string; before: Visibility; after: Visibility }>();

function apply(doc: Document, values: Visibility) {
  const label = S.history.layerVisibility;
  const parts: Command[] = [];
  for (const layer of doc.layers) {
    const visible = values.get(layer.id);
    if (visible === undefined || visible === layer.visible) continue;
    const before = snapshotLayerProps(layer);
    parts.push(
      new SetLayerPropsCommand({ layerId: layer.id, before, after: { ...before, visible }, label }),
    );
  }
  if (doc.groups.some((group) => values.has(group.id) && values.get(group.id) !== group.visible)) {
    const after = doc.groups.map((g) => {
      const group = g.clone();
      group.visible = values.get(g.id) ?? g.visible;
      return group;
    });
    parts.push(new SetGroupsCommand({ before: doc.groups, after, label }));
  }
  if (parts.length) doc.execute(new CompositeCommand(label, parts));
}

export function sweepVisibility(store: WorkspaceHost, ids: string[], visible: boolean) {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (doc) apply(doc, new Map(ids.map((id) => [id, visible])));
}

export function soloVisibility(store: WorkspaceHost, id: string) {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc) return;
  const current = snapshot(doc);
  if (!current.has(id)) return;
  const previous = solo.get(doc);
  const unchanged =
    previous &&
    previous.after.size === current.size &&
    [...current].every(([key, value]) => previous.after.get(key) === value);
  if (unchanged && previous.id === id) {
    apply(doc, previous.before);
    solo.delete(doc);
    return;
  }
  const before = unchanged ? previous.before : current;
  const after = new Map(before);
  const group = doc.groupById(id);
  for (const layer of doc.layers)
    after.set(
      layer.id,
      group?.memberIds.includes(layer.id) ? before.get(layer.id)! : layer.id === id,
    );
  for (const g of doc.groups) after.set(g.id, g.id === id || g.memberIds.includes(id));
  apply(doc, after);
  solo.set(doc, { id, before, after });
}
