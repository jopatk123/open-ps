import { normalizeHex } from '../lib/color';
import { defaultEffects, resolveEffects, type TextEffects } from '../document/textEffects';
import { defaultTextToolOptions, type TextToolOptions } from '../tools/Tool';
import { S } from './strings';

export type { TextEffects };
type Preset = { color: string; options: Partial<TextToolOptions> & { effects: TextEffects } };
function preset(
  color: string,
  fontSize: number,
  effects: Partial<TextEffects>,
  fauxBold = true,
  align?: TextToolOptions['align'],
): Preset {
  return {
    color,
    options: {
      ...(align ? { align } : {}),
      fontSize,
      fauxBold,
      effects: { ...defaultEffects, ...effects },
    },
  };
}
export const textPresets: Record<keyof typeof S.textEffects.names, Preset> = {
  cover: preset('#ffffff', 64, { stroke: true, strokeWidth: 4, shadow: true }),
  subtitle: preset('#ffffff', 32, { stroke: true }, true, 'center'),
  meme: preset('#101010', 48, { stroke: true, strokeWidth: 4, strokeColor: '#ffffff' }),
  watermark: preset(
    '#dddddd',
    16,
    { shadow: true, shadowOpacity: 35, shadowBlur: 2, shadowDistance: 1 },
    false,
  ),
  note: preset('#ffffff', 22, { background: true }, false),
  emphasis: preset('#ffdd33', 48, { shadow: true, shadowOpacity: 85, shadowBlur: 3 }),
};

export function restoreTextPreset(raw: unknown) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('color' in raw) ||
    typeof raw.color !== 'string' ||
    !('options' in raw) ||
    !raw.options ||
    typeof raw.options !== 'object'
  )
    return null;
  const color = normalizeHex(raw.color);
  if (!color) return null;
  const o = raw.options as Record<string, unknown>;
  const options = defaultTextToolOptions(S.fonts[0]!.value);
  if (typeof o.fontFamily === 'string') options.fontFamily = o.fontFamily;
  if (o.align === 'center' || o.align === 'right') options.align = o.align;
  for (const key of ['fauxBold', 'fauxItalic', 'underline', 'strikethrough', 'allCaps'] as const)
    options[key] = o[key] === true;
  for (const [key, min, max] of [
    ['fontSize', 1, 1000],
    ['leadingPx', 1, 2000],
    ['tracking', -1000, 1000],
    ['scaleX', 10, 1000],
    ['scaleY', 10, 1000],
  ] as const) {
    const v = o[key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) options[key] = v;
  }
  options.effects = resolveEffects(o.effects);
  return { color, options };
}
