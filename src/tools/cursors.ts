import type { SelectionMode } from '../document/Selection';
import type { ToolContext, MarqueeMode } from './Tool';
import { pointerSelectionMode } from './selectionMode';

/** 黑白双描边保持深浅背景上的对比度。工具图标在模块加载时生成。 */
function cursor(path: string, x: number, y: number, angle = 0, filled = false) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" stroke-linecap="round" stroke-linejoin="round" fill="${filled ? 'white' : 'none'}"><g transform="rotate(${angle} 13 13)"><path d="${path}" stroke="white" stroke-width="3.8"/><path d="${path}" stroke="black" stroke-width="1.6"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, crosshair`;
}
export const bucketCursor = cursor(
  'M3 13L12 4L21 13L13 21Z M3 13H21 M12 10V5Q12 2 9 2Q6 2 6 5V10 M3 17V21 M1 19H5',
  3,
  19,
);
export const eyedropperCursor = cursor(
  'M3 23L5 18L15 8L18 11L8 21Z M13 6L20 13 M16 8L20 4Q24 2 23 6L18 11',
  3,
  23,
);

export const preciseCursor = cursor('M3 13H11 M15 13H23 M13 3V11 M13 15V23', 13, 13);
const plus = ' M17 20H24 M20.5 16.5V23.5';
const nib =
  'M3 23L6 10L16 6L20 10L16 20Z M3 23L10 16 M10 16a1.6 1.6 0 1 0 2.26-2.26A1.6 1.6 0 0 0 10 16 M14 5L21 12L24 9L17 2Z';
const arrow = cursor('M3 2V21L8 16L12 24L15 22L11 14H19Z', 3, 2, 0, true);
export const penCursors = {
  start: cursor(nib + ' M1.8 5H8.2 M5 1.8V8.2 M2.7 2.7L7.3 7.3 M2.7 7.3L7.3 2.7', 3, 23),
  draw: cursor(nib, 3, 23),
  insert: cursor(nib + ' M2 5H9 M5.5 1.5V8.5', 3, 23),
  close: cursor(nib + ' M2 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0', 3, 23),
  anchor: arrow,
  handle: arrow,
  convert: cursor('M3 19L12 5L22 19 M10 3H14V7H10Z', 12, 5),
  closed: arrow,
};
export const moveCursor = cursor(
  'M2 2V16L6 12H12Z M9 17H24 M12 14L9 17L12 20 M21 14L24 17L21 20 M17 10V24 M14 13L17 10L20 13 M14 21L17 24L20 21',
  2,
  2,
);
export const cropCursor = cursor('M2 6H20V24 M6 2V20H24 M9 17L17 9', 6, 6);
export const newTextCursor = cursor(
  'M4 3Q9 3 9 6Q9 3 14 3 M9 6V20 M4 23Q9 23 9 20Q9 23 14 23' + plus,
  9,
  13,
);
export const sampleCursor = cursor(
  'M4 13a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M2 13H9 M17 13H24 M13 2V9 M13 17V24 M13 13h.1',
  13,
  13,
);

function variants(path: string, x: number, y: number) {
  return {
    replace: cursor(path, x, y),
    add: cursor(path + plus, x, y),
    subtract: cursor(path + ' M17 20H24', x, y),
    intersect: cursor(path + ' M17 17L23 23 M17 23L23 17', x, y),
  };
}
const selection = {
  marquee: { ...variants('M2 10H18 M10 2V18', 10, 10), replace: 'crosshair' },
  magicWand: variants(
    'M7 8L16 17L18 15L9 6Z M10 11L12 9 M2 5H8 M5 2V8 M13 3H17 M15 1V5 M2 13H6 M4 11V15',
    5,
    5,
  ),
  lasso: variants('M8 14C-1 11 1 3 10 3C22 3 22 15 10 15C5 15 6 10 10 12C16 15 8 18 11 23', 8, 14),
};
export function selectionCursor(
  tool: keyof typeof selection,
  ctx: ToolContext,
  mode: MarqueeMode,
  active?: SelectionMode,
) {
  const operation =
    active ?? pointerSelectionMode({ shift: !!ctx.shiftDown, alt: ctx.altDown }, mode);
  return selection[tool][operation];
}

const rotations = Array.from({ length: 8 }, (_, i) =>
  cursor('M4 16Q13 4 22 16 M4 10V16H10 M16 16H22V10', 13, 13, i * 45),
);
export function rotateCursor(dx: number, dy: number) {
  return rotations[(Math.round((Math.atan2(dy, dx) * 4) / Math.PI) + 10) % 8]!;
}
