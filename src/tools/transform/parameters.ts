import { boxFromRect, type TransformBox } from '../../lib/affine';
import type { Rect } from '../../lib/geometry';

export type TransformField = 'cx' | 'cy' | 'width' | 'height' | 'rotation';
export type TransformAction = 'flipX' | 'flipY' | 'left90' | 'right90' | 'halfTurn' | 'reset';
export type TransformEdit = TransformAction | { field: TransformField; value: number };

export function normalizeAngle(angle: number): number {
  const turn = 2 * Math.PI;
  const remainder = angle % turn;
  return Math.abs(remainder) < 1e-10
    ? 0
    : remainder > Math.PI
      ? remainder - turn
      : remainder < -Math.PI
        ? remainder + turn
        : remainder;
}

export function editBox(
  box: TransformBox,
  source: Rect,
  edit: TransformEdit,
  linked: boolean,
): TransformBox {
  switch (edit) {
    case 'reset':
      return boxFromRect(source);
    case 'flipX':
      return { ...box, width: -box.width };
    case 'flipY':
      return { ...box, height: -box.height };
    case 'left90':
    case 'right90':
    case 'halfTurn': {
      const turns = edit === 'halfTurn' ? 2 : edit === 'left90' ? -1 : 1;
      return { ...box, rotation: normalizeAngle(box.rotation + (turns * Math.PI) / 2) };
    }
  }
  const { field, value } = edit;
  if (!Number.isFinite(value)) return box;
  if (field === 'rotation')
    return { ...box, rotation: normalizeAngle(((value % 360) * Math.PI) / 180) };
  if (field === 'cx' || field === 'cy') return { ...box, [field]: value };
  if (value < 1) return box;
  const other = field === 'width' ? 'height' : 'width';
  const factor = linked ? Math.max(value / Math.abs(box[field]), 1 / Math.abs(box[other])) : 1;
  return {
    ...box,
    [field]: linked ? box[field] * factor : Math.sign(box[field]) * value,
    [other]: box[other] * factor,
  };
}
