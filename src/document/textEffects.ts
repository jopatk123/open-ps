import { normalizeHex } from '../lib/color';
import { clamp } from '../lib/geometry';

export const defaultEffects = {
  stroke: false,
  strokeColor: '#000000',
  strokeWidth: 2,
  shadow: false,
  shadowColor: '#000000',
  shadowOpacity: 60,
  shadowDistance: 4,
  shadowBlur: 6,
  shadowAngle: 45,
  background: false,
  backgroundColor: '#000000',
  backgroundOpacity: 70,
  padding: 6,
  radius: 4,
};
export type TextEffects = typeof defaultEffects;

export function resolveEffects(raw: unknown): TextEffects {
  const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  function num(key: keyof TextEffects, max: number, min = 0) {
    const n = value[key];
    return typeof n === 'number' && Number.isFinite(n)
      ? clamp(Math.round(n), min, max)
      : Number(defaultEffects[key]);
  }
  function color(v: unknown) {
    return (typeof v === 'string' && normalizeHex(v)) || '#000000';
  }
  return {
    stroke: value.stroke === true,
    strokeColor: color(value.strokeColor),
    strokeWidth: num('strokeWidth', 64, 1),
    shadow: value.shadow === true,
    shadowColor: color(value.shadowColor),
    shadowOpacity: num('shadowOpacity', 100),
    shadowDistance: num('shadowDistance', 256),
    shadowBlur: num('shadowBlur', 128),
    shadowAngle: num('shadowAngle', 360),
    background: value.background === true,
    backgroundColor: color(value.backgroundColor),
    backgroundOpacity: num('backgroundOpacity', 100),
    padding: num('padding', 256),
    radius: num('radius', 256),
  };
}

export function shadowOffset(e: TextEffects) {
  const angle = (e.shadowAngle * Math.PI) / 180;
  return {
    x: Math.round(Math.cos(angle) * e.shadowDistance),
    y: Math.round(Math.sin(angle) * e.shadowDistance),
  };
}
