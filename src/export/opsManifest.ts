import type { RGBA } from '../lib/color';
import { isBlendMode, type BlendMode } from '../document/ops/blendModes';
import type { TextSource } from '../document/Layer';
import { validateDocumentSize } from '../lib/limits';

export const OPS_KIND = 'open-ps-project';
export const OPS_SCHEMA_VERSION = 1;
export const MAX_OPS_LAYERS = 256;

export interface OpsLayerManifest {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  x: number;
  y: number;
  file: string;
  text: TextSource | null;
}

export interface OpsManifest {
  schemaVersion: number;
  kind: string;
  name: string;
  width: number;
  height: number;
  activeLayerId: string;
  nextLayerNumber: number;
  layers: OpsLayerManifest[];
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
  if (raw.schemaVersion !== OPS_SCHEMA_VERSION) throw new OpsManifestError('version');
  const name = asString(raw.name, 'untitled');
  const width = asInt(raw.width);
  const height = asInt(raw.height);
  if (validateDocumentSize(width, height)) throw new OpsManifestError('size');
  const layersRaw = raw.layers;
  if (!Array.isArray(layersRaw) || layersRaw.length === 0 || layersRaw.length > MAX_OPS_LAYERS) {
    throw new OpsManifestError('layers');
  }
  const ids = new Set<string>();
  const layers = layersRaw.map((item) => parseLayer(item, ids));
  const activeLayerId = asString(raw.activeLayerId, layers.at(-1)?.id ?? '');
  if (!layers.some((layer) => layer.id === activeLayerId)) throw new OpsManifestError('active');
  const nextLayerNumber = Math.max(asInt(raw.nextLayerNumber, layers.length + 1), 1);
  return {
    schemaVersion: OPS_SCHEMA_VERSION,
    kind: OPS_KIND,
    name,
    width,
    height,
    activeLayerId,
    nextLayerNumber,
    layers,
  };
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
