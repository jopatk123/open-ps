import type { WorkPath } from '../document/workPath';
import { validAdjustment, type Adjustment } from '../lib/adjustments/model';
import { validateDocumentSize } from '../lib/limits';
import type { RGBA } from '../lib/color';
import { isBlendMode, type BlendMode } from '../document/ops/blendModes';
import { resolveEffects } from '../document/textEffects';
import type { TextSource } from '../document/Layer';
import { groupsAreContiguous } from '../document/ops/layerGroups';
import { DEFAULT_RESOLUTION, isValidResolution } from '../lib/units';
import { MAX_ZIP_ENTRIES } from './zip';

export const OPS_KIND = 'open-ps-project';
export const OPS_SCHEMA_VERSION = 1;
export const OPS_SCHEMA_VERSION_GROUPS = 2;
export const OPS_FEATURE_GROUPS = 'groups';
export const OPS_FEATURE_MASKS = 'masks';
export const OPS_SCHEMA_VERSION_ADJUSTMENTS = 3;
export const OPS_FEATURE_ADJUSTMENTS = 'adjustments';
export const OPS_FEATURE_PATH = 'workPath';
export const OPS_KNOWN_FEATURES = [
  OPS_FEATURE_PATH,
  OPS_FEATURE_ADJUSTMENTS,
  OPS_FEATURE_GROUPS,
  OPS_FEATURE_MASKS,
] as const;
export const MAX_OPS_LAYERS = MAX_ZIP_ENTRIES - 1;

export interface OpsLayerManifest {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  locked?: boolean;
  x: number;
  y: number;
  file?: string;
  adjustment?: Adjustment;
  width?: number;
  height?: number;
  mask?: string;
  text: TextSource | null;
}

export interface OpsGroupManifest {
  id: string;
  name: string;
  visible: boolean;
  memberIds: string[];
}

export interface OpsManifest {
  schemaVersion: number;
  kind: string;
  name: string;
  width: number;
  height: number;
  /** 像素/英寸；旧工程缺省为 72。 */
  resolution?: number;
  activeLayerId: string;
  nextLayerNumber: number;
  nextGroupNumber?: number;
  requiredFeatures?: string[];
  layers: OpsLayerManifest[];
  workPath?: WorkPath;
  groups?: OpsGroupManifest[];
}

export class OpsManifestError extends Error {
  constructor(message = 'manifest') {
    super(message);
    this.name = 'OpsManifestError';
  }
}

export function parseOpsManifest(json: string): OpsManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch {
    throw new OpsManifestError('json');
  }
  if (!isRecord(raw)) throw new OpsManifestError('shape');
  if (raw.kind !== OPS_KIND) throw new OpsManifestError('kind');
  const schemaVersion = asInt(raw.schemaVersion);
  if (
    schemaVersion !== OPS_SCHEMA_VERSION &&
    schemaVersion !== OPS_SCHEMA_VERSION_GROUPS &&
    schemaVersion !== OPS_SCHEMA_VERSION_ADJUSTMENTS
  ) {
    throw new OpsManifestError('version');
  }
  const requiredFeatures = parseFeatures(raw.requiredFeatures);
  const name = asString(raw.name, 'untitled');
  const width = asInt(raw.width);
  const height = asInt(raw.height);
  const resolution = asNumber(raw.resolution, DEFAULT_RESOLUTION);
  if (!isValidResolution(resolution)) throw new OpsManifestError('resolution');
  const layersRaw = raw.layers;
  if (!Array.isArray(layersRaw) || layersRaw.length === 0 || layersRaw.length > MAX_OPS_LAYERS) {
    throw new OpsManifestError('layers');
  }
  const ids = new Set<string>();
  const layers = layersRaw.map((item) => parseLayer(item, ids));
  const workPath = parsePath(raw.workPath);
  if (!!workPath !== requiredFeatures.includes(OPS_FEATURE_PATH))
    throw new OpsManifestError('workPath');
  const adjusted = layers.some((l) => l.adjustment);
  if (
    adjusted !== (schemaVersion === OPS_SCHEMA_VERSION_ADJUSTMENTS) ||
    adjusted !== requiredFeatures.includes(OPS_FEATURE_ADJUSTMENTS)
  )
    throw new OpsManifestError('adjustments');
  const activeLayerId = asString(raw.activeLayerId, layers.at(-1)?.id ?? '');
  if (!layers.some((layer) => layer.id === activeLayerId)) throw new OpsManifestError('active');
  const nextLayerNumber = Math.max(asInt(raw.nextLayerNumber, layers.length + 1), 1);
  const groups = parseGroups(
    raw.groups,
    layers.map((layer) => layer.id),
  );
  const nextGroupNumber = Math.max(asInt(raw.nextGroupNumber, groups.length + 1), 1);
  return {
    workPath,
    schemaVersion,
    kind: OPS_KIND,
    name,
    width,
    height,
    resolution,
    activeLayerId,
    nextLayerNumber,
    nextGroupNumber,
    requiredFeatures: requiredFeatures.length ? requiredFeatures : undefined,
    layers,
    groups: groups.length ? groups : undefined,
  };
}

function parseFeatures(raw: unknown): string[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new OpsManifestError('features');
  const known = new Set<string>(OPS_KNOWN_FEATURES);
  const features: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item) throw new OpsManifestError('features');
    if (!known.has(item)) throw new OpsManifestError('features');
    if (!features.includes(item)) features.push(item);
  }
  return features;
}

function parseGroups(raw: unknown, stackIds: readonly string[]): OpsGroupManifest[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new OpsManifestError('groups');
  const indexById = new Map(stackIds.map((id, index) => [id, index]));
  const groupIds = new Set<string>();
  const groups = raw.map((item) => {
    if (!isRecord(item)) throw new OpsManifestError('group');
    const id = asString(item.id);
    if (!id || groupIds.has(id) || indexById.has(id) || !/^[\w.-]+$/.test(id)) {
      throw new OpsManifestError('group-id');
    }
    groupIds.add(id);
    const memberIdsRaw = item.memberIds;
    if (!Array.isArray(memberIdsRaw) || memberIdsRaw.length === 0)
      throw new OpsManifestError('members');
    const memberIds = memberIdsRaw.map((member) => asString(member));
    return {
      id,
      name: asString(item.name, '组'),
      visible: item.visible !== false,
      memberIds,
    };
  });
  if (!groupsAreContiguous(stackIds, groups)) throw new OpsManifestError('members');
  // 早期工程可能在重排后仍保留旧成员顺序，以像素栈为准。
  for (const group of groups) {
    group.memberIds.sort((a, b) => indexById.get(a)! - indexById.get(b)!);
  }
  return groups;
}

function parseLayer(raw: unknown, ids: Set<string>): OpsLayerManifest {
  if (!isRecord(raw)) throw new OpsManifestError('layer');
  const id = asString(raw.id);
  if (!id || ids.has(id) || !/^[\w.-]+$/.test(id)) throw new OpsManifestError('id');
  ids.add(id);
  const file = asString(raw.file, `layers/${id}.png`);
  if (!file.startsWith('layers/') || file.includes('..')) throw new OpsManifestError('file');
  let adjustment: Adjustment | undefined;
  let width: number | undefined, height: number | undefined;
  if (raw.adjustment !== undefined) {
    if (!validAdjustment(raw.adjustment) || raw.text != null)
      throw new OpsManifestError('adjustment');
    adjustment = raw.adjustment;
    width = asInt(raw.width);
    height = asInt(raw.height);
    if (validateDocumentSize(width, height)) throw new OpsManifestError('size');
  }
  const blend = asString(raw.blendMode, 'normal');
  if (!isBlendMode(blend)) throw new OpsManifestError('blend');
  const opacity = asNumber(raw.opacity, 1);
  if (!(opacity >= 0 && opacity <= 1)) throw new OpsManifestError('opacity');
  return {
    id,
    name: asString(raw.name, '图层'),
    visible: raw.visible !== false,
    opacity,
    blendMode: blend,
    locked: raw.locked === true,
    x: asInt(raw.x, 0),
    y: asInt(raw.y, 0),
    file: adjustment ? undefined : file,
    adjustment,
    width,
    height,
    mask: parseMaskFile(raw.mask),
    text: parseText(raw.text),
  };
}

function parseMaskFile(raw: unknown): string | undefined {
  if (raw == null) return undefined;
  const file = asString(raw);
  if (!file.startsWith('masks/') || file.includes('..')) throw new OpsManifestError('mask');
  return file;
}

function parseText(raw: unknown): TextSource | null {
  if (raw == null) return null;
  if (!isRecord(raw)) throw new OpsManifestError('text');
  const align = asString(raw.align, 'left');
  if (align !== 'left' && align !== 'center' && align !== 'right')
    throw new OpsManifestError('align');
  const color = parseColor(raw.color);
  const fontSizePx = asNumber(raw.fontSizePx);
  if (!(fontSizePx > 0)) throw new OpsManifestError('fontSize');
  const text: TextSource = {
    content: asString(raw.content),
    fontFamily: asString(raw.fontFamily, 'sans-serif'),
    fontSizePx,
    color,
    align,
  };
  if (raw.effects) text.effects = resolveEffects(raw.effects);
  if ('leadingPx' in raw) {
    text.leadingPx = raw.leadingPx == null ? null : asNumber(raw.leadingPx);
  }
  if ('tracking' in raw) text.tracking = asNumber(raw.tracking, 0);
  if ('scaleX' in raw) text.scaleX = asNumber(raw.scaleX, 100);
  if ('scaleY' in raw) text.scaleY = asNumber(raw.scaleY, 100);
  if ('fauxBold' in raw) text.fauxBold = raw.fauxBold === true;
  if ('fauxItalic' in raw) text.fauxItalic = raw.fauxItalic === true;
  if ('allCaps' in raw) text.allCaps = raw.allCaps === true;
  if ('underline' in raw) text.underline = raw.underline === true;
  if ('strikethrough' in raw) text.strikethrough = raw.strikethrough === true;
  return text;
}

function parseColor(raw: unknown): RGBA {
  if (!isRecord(raw)) throw new OpsManifestError('color');
  const r = asInt(raw.r);
  const g = asInt(raw.g);
  const b = asInt(raw.b);
  const a = asInt(raw.a, 255);
  for (const c of [r, g, b, a]) {
    if (c < 0 || c > 255) throw new OpsManifestError('color');
  }
  return { r, g, b, a };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback?: string): string {
  if (typeof value === 'string') return value;
  if (fallback !== undefined) return fallback;
  throw new OpsManifestError('string');
}

function asNumber(value: unknown, fallback?: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new OpsManifestError('number');
}

function asInt(value: unknown, fallback?: number): number {
  const n = asNumber(value, fallback);
  if (!Number.isInteger(n)) throw new OpsManifestError('int');
  return n;
}

function parsePath(raw: unknown): WorkPath | undefined {
  if (raw === undefined) return;
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.anchors) ||
    !raw.anchors.length ||
    typeof raw.closed !== 'boolean' ||
    (raw.closed && raw.anchors.length < 3)
  )
    throw new OpsManifestError('path');
  function point(p: unknown) {
    if (
      !isRecord(p) ||
      typeof p.x !== 'number' ||
      typeof p.y !== 'number' ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y)
    )
      throw new OpsManifestError('point');
    return { x: p.x, y: p.y };
  }
  return {
    closed: raw.closed,
    anchors: raw.anchors.map((a: unknown) => {
      if (!isRecord(a) || (a.corner !== undefined && typeof a.corner !== 'boolean'))
        throw new OpsManifestError('anchor');
      return {
        point: point(a.point),
        inHandle: a.inHandle === null ? null : point(a.inHandle),
        outHandle: a.outHandle === null ? null : point(a.outHandle),
        corner: a.corner,
      };
    }),
  };
}
