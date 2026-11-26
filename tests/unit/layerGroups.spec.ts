// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { CompositeCommand } from '../../src/document/history/Command';
import { SetGroupsCommand } from '../../src/document/history/commands/SetGroupsCommand';
import { Layer } from '../../src/document/Layer';
import { LayerGroup } from '../../src/document/LayerGroup';
import {
  canGroupLayerIds,
  createGroupFromIds,
  isEffectivelyVisible,
  panelRows,
  reorderByPanelDrop,
} from '../../src/document/ops/layerGroups';
import { compositeLayers } from '../../src/document/ops/compositeLayers';
import { createSurface, readPixels, writePixels } from '../../src/document/surface';
import { encodeOps } from '../../src/export/encodeOps';
import { utf8Decode } from '../../src/export/bytes';
import { importOpsBytes } from '../../src/export/importOps';
import { parseOpsManifest } from '../../src/export/opsManifest';
import { unpackZip } from '../../src/export/zip';

function docWithLayers(names: string[]) {
  const d = createDocument({
    name: 't',
    width: 4,
    height: 4,
    baseLayerName: names[0]!,
    nextLayerNumber: names.length + 1,
  });
  for (const name of names.slice(1)) {
    d.insertLayer(new Layer({ name, width: 4, height: 4 }), d.layers.length);
  }
  return d;
}

describe('图层组', () => {
  it('只把连续顶层图层编组，锁定或已分组则拒绝', () => {
    const d = docWithLayers(['背景', 'A', 'B']);
    const ids = d.layers.map((layer) => layer.id);
    expect(canGroupLayerIds(d.layers, d.groups, ids.slice(1))).toBe(true);
    d.layers[1]!.locked = true;
    expect(canGroupLayerIds(d.layers, d.groups, ids.slice(1))).toBe(false);
    d.layers[1]!.locked = false;
    d.setGroups(createGroupFromIds(d.layers, d.groups, [ids[1]!], '组 1')!);
    expect(canGroupLayerIds(d.layers, d.groups, [ids[2]!])).toBe(true);
    expect(canGroupLayerIds(d.layers, d.groups, [ids[1]!, ids[2]!])).toBe(false);
  });

  it('组隐藏时成员不参与合成，折叠不影响像素', () => {
    const d = docWithLayers(['背景', '覆盖']);
    writePixels(
      d.layers[1]!.surface,
      {
        data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
        width: 2,
        height: 2,
      },
      0,
      0,
    );
    d.setGroups([new LayerGroup({ name: '组 1', memberIds: [d.layers[1]!.id], visible: false })]);
    expect(isEffectivelyVisible(d.layers[1]!, d.groups)).toBe(false);
    const surface = createSurface(4, 4);
    compositeLayers(d.layers, surface, { x: 0, y: 0, width: 4, height: 4 }, { groups: d.groups });
    expect([...readPixels(surface, { x: 0, y: 0, width: 1, height: 1 }).data.slice(0, 4)]).toEqual([
      0, 0, 0, 0,
    ]);
    d.groups[0]!.visible = true;
    compositeLayers(d.layers, surface, { x: 0, y: 0, width: 4, height: 4 }, { groups: d.groups });
    expect(readPixels(surface, { x: 0, y: 0, width: 1, height: 1 }).data[0]).toBe(255);
  });

  it('创建与解散可一步撤销，隐藏组解散后成员保持隐藏', () => {
    const d = docWithLayers(['背景', 'A', 'B']);
    const ids = [d.layers[1]!.id, d.layers[2]!.id];
    const after = createGroupFromIds(d.layers, d.groups, ids, '组 1')!;
    after[0]!.visible = false;
    d.execute(new SetGroupsCommand({ before: [], after, nextGroupDelta: 1, label: '图层编组' }));
    expect(d.groups).toHaveLength(1);
    d.execute(
      new CompositeCommand('取消编组', [
        new SetGroupsCommand({ before: d.groups, after: [], label: '取消编组' }),
      ]),
    );
    d.undo();
    expect(d.groups[0]?.visible).toBe(false);
    d.undo();
    expect(d.groups).toHaveLength(0);
  });

  it('面板折叠只隐藏组成员行，整组拖排保持成员顺序', () => {
    const d = docWithLayers(['背景', 'A', 'B', 'C']);
    const [bg, a, b, c] = d.layers.map((layer) => layer.id);
    d.setGroups(createGroupFromIds(d.layers, d.groups, [a!, b!], '组 1')!);
    const groupId = d.groups[0]!.id;
    const collapsed = panelRows(
      d.layers.map((layer) => layer.id),
      d.groups,
      new Set([groupId]),
    );
    expect(collapsed.map((row) => (row.kind === 'group' ? row.name : row.id))).toEqual([
      c,
      '组 1',
      bg,
    ]);
    const toFront = reorderByPanelDrop({
      stackIds: d.layers.map((layer) => layer.id),
      groups: d.groups,
      collapsed: new Set(),
      moving: { type: 'group', id: groupId },
      displayInsertAt: 0,
    });
    expect(toFront).toEqual([bg, c, a, b]);
    const ungrouped = reorderByPanelDrop({
      stackIds: [bg!, a!, b!],
      groups: [],
      collapsed: new Set(),
      moving: { type: 'layers', ids: [b!] },
      displayInsertAt: 2,
    });
    expect(ungrouped).toEqual([bg, b, a]);
  });

  it('含组工程写 schema 2，无组仍写 schema 1，旧工程可打开', async () => {
    const d = docWithLayers(['背景', 'A']);
    d.setGroups(createGroupFromIds(d.layers, d.groups, [d.layers[1]!.id], '组 1')!);
    const bytes = await encodeOps(d);
    const opened = await importOpsBytes(bytes);
    expect(opened.groups).toHaveLength(1);
    expect(opened.groups[0]?.memberIds).toEqual([d.layers[1]!.id]);
    const json = JSON.stringify({
      schemaVersion: 1,
      kind: 'open-ps-project',
      name: '旧',
      width: 1,
      height: 1,
      activeLayerId: 'a',
      nextLayerNumber: 2,
      layers: [
        {
          id: 'a',
          name: '背景',
          visible: true,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
          file: 'layers/a.png',
          text: null,
        },
      ],
    });
    expect(parseOpsManifest(json).groups).toBeUndefined();
    expect(() =>
      parseOpsManifest(
        JSON.stringify({
          ...JSON.parse(json),
          schemaVersion: 2,
          requiredFeatures: ['vector-masks'],
        }),
      ),
    ).toThrow();
  });

  it('读取早期工程时以像素栈恢复组成员顺序', async () => {
    const d = docWithLayers(['背景', 'A', 'B']);
    const members = d.layers.slice(1).map((layer) => layer.id);
    d.setGroups([new LayerGroup({ name: '组 1', memberIds: [...members].reverse() })]);
    const entries = await unpackZip(await encodeOps(d));
    const json = utf8Decode(entries.find((entry) => entry.name === 'manifest.json')!.data);
    expect(parseOpsManifest(json).groups?.[0]?.memberIds).toEqual(members);
  });
});
