import type { RGBA } from '../lib/color';
import { isBlendMode, type BlendMode } from '../document/ops/blendModes';
import type { TextSource } from '../document/Layer';
import { MAX_ZIP_ENTRIES } from './zip';

export const OPS_KIND = 'open-ps-project';
export const OPS_SCHEMA_VERSION = 1;
export const OPS_SCHEMA_VERSION_GROUPS = 2;
export const OPS_FEATURE_GROUPS = 'groups';
export const OPS_KNOWN_FEATURES = [OPS_FEATURE_GROUPS] as const;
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
  file: string;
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
  activeLayerId: string;
  nextLayerNumber: number;
  nextGroupNumber?: number;
  requiredFeatures?: string[];
  layers: OpsLayerManifest[];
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
  if (schemaVersion !== OPS_SCHEMA_VERSION && schemaVersion !== OPS_SCHEMA_VERSION_GROUPS) {
    throw new OpsManifestError('version');
  }
  const requiredFeatures = parseFeatures(raw.requiredFeatures);
  const name = asString(raw.name, 'untitled');
  const width = asInt(raw.width);
  const height = asInt(raw.height);
  const layersRaw = raw.layers;
  if (!Array.isArray(layersRaw) || layersRaw.length === 0 || layersRaw.length > MAX_OPS_LAYERS) {
    throw new OpsManifestError('layers');
  }
  const ids = new Set<string>();
  const layers = layersRaw.map((item) => parseLayer(item, ids));
  const activeLayerId = asString(raw.activeLayerId, layers.at(-1)?.id ?? '');
  if (!layers.some((layer) => layer.id === activeLayerId)) throw new OpsManifestError('active');
  const nextLayerNumber = Math.max(asInt(raw.nextLayerNumber, layers.length + 1), 1);
  const groups = parseGroups(
    raw.groups,
    ids,
    layers.map((layer) => layer.id),
  );
  const nextGroupNumber = Math.max(asInt(raw.nextGroupNumber, groups.length + 1), 1);
  return {
    schemaVersion,
    kind: OPS_KIND,
    name,
    width,
    height,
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

function parseGroups(
  raw: unknown,
  layerIds: Set<string>,
  stackIds: readonly string[],
): OpsGroupManifest[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new OpsManifestError('groups');
  const groupIds = new Set<string>();
  const owned = new Set<string>();
  const groups = raw.map((item) => {
    if (!isRecord(item)) throw new OpsManifestError('group');
    const id = asString(item.id);
    if (!id || groupIds.has(id) || layerIds.has(id) || !/^[\w.-]+$/.test(id)) {
      throw new OpsManifestError('group-id');
    }
    groupIds.add(id);
    const memberIdsRaw = item.memberIds;
    if (!Array.isArray(memberIdsRaw) || memberIdsRaw.length === 0)
      throw new OpsManifestError('members');
    const memberIds = memberIdsRaw.map((member) => {
      const memberId = asString(member);
      if (!layerIds.has(memberId) || owned.has(memberId)) throw new OpsManifestError('members');
      owned.add(memberId);
      return memberId;
    });
    return {
      id,
      name: asString(item.name, '组'),
      visible: item.visible !== false,
      memberIds,
    };
  });
  for (const group of groups) {
    const indexes = group.memberIds.map((id) => stackIds.indexOf(id));
    const lo = Math.min(...indexes);
    const hi = Math.max(...indexes);
    if (hi - lo + 1 !== group.memberIds.length) throw new OpsManifestError('members');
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
    file,
    text: parseText(raw.text),
  };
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
