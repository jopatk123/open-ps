import { S } from '../../app/strings';
const labels = new Map<string, string>();

// 本地字体缺失时，同一段文字会随兜底字体改变宽度。只提示，不禁止选择。
export function fontLabel(font: { value: string; label: string }) {
  const cached = labels.get(font.value);
  if (cached) return cached;
  if (typeof CanvasRenderingContext2D === 'undefined') return font.label;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return font.label;
  function width(fallback: string) {
    ctx!.font = '36px ' + font.value + ', ' + fallback;
    return ctx!.measureText('WiM . 0123456789').width;
  }
  const label =
    width('monospace') === width('serif') ? font.label : font.label + S.textEffects.missing;
  labels.set(font.value, label);
  return label;
}
