import type { Viewport } from '../../canvas/Viewport';
import {
  SCALE_HANDLES,
  containsLocal,
  handlePoint,
  localToWorld,
  worldToLocal,
  type ScaleHandle,
  type TransformBox,
  type TransformHit,
} from '../../lib/affine';
import type { Point } from '../../lib/geometry';

const HIT = 8;
const BLUE = '#268cff';
export const rotateCursor =
  'url("data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M5 15a8 8 0 1 1 14 1l-4 4m0-6v6h6" stroke="white" stroke-width="4" fill="none"/><path d="M5 15a8 8 0 1 1 14 1l-4 4m0-6v6h6" stroke="black" stroke-width="2" fill="none"/></svg>',
  ) +
  '") 12 12, grab';

// 微小对象把控制点向外移，给中心留出可拖动区域。命中和绘制共用屏幕坐标。
function controls(box: TransformBox, vp: Viewport) {
  const center = vp.toScreen({ x: box.cx, y: box.cy });
  const width = box.width * vp.zoom,
    height = box.height * vp.zoom;
  const frame = { ...box, cx: center.x, cy: center.y, width, height };
  const outer = {
    ...frame,
    width: Math.sign(width) * Math.max(20, Math.abs(width)),
    height: Math.sign(height) * Math.max(20, Math.abs(height)),
  };
  const handles = SCALE_HANDLES.filter(
    (h) => h.length === 2 || (Math.abs(width) >= 36 && Math.abs(height) >= 36),
  ).map((h) => ({ h, p: handlePoint(outer, h) }));
  const top = localToWorld(frame, 0, -Math.abs(height) / 2);
  const knob = localToWorld(frame, 0, -Math.abs(height) / 2 - 24);
  return { center, frame, handles, top, knob };
}

export function hitTest(box: TransformBox, screen: Point, vp: Viewport): TransformHit | null {
  const { frame, handles } = controls(box, vp);
  let best: ScaleHandle | null = null;
  let distance = HIT;
  for (const { h, p } of handles) {
    const d = Math.hypot(screen.x - p.x, screen.y - p.y);
    if (d <= distance) {
      best = h;
      distance = d;
    }
  }
  // 外移后，实际图像的角仍然可以抓取。
  if (!best && handles.length === 4) {
    const radius = Math.min(8, Math.abs(frame.width) / 3, Math.abs(frame.height) / 3);
    for (const { h } of handles) {
      const corner = handlePoint(frame, h);
      if (Math.hypot(screen.x - corner.x, screen.y - corner.y) <= radius) return h;
    }
  }
  if (best) return best;
  if (containsLocal(frame, screen)) return 'move';
  const local = worldToLocal(frame, screen);
  const dx = Math.max(0, Math.abs(local.x) - Math.abs(frame.width) / 2);
  const dy = Math.max(0, Math.abs(local.y) - Math.abs(frame.height) / 2);
  return Math.hypot(dx, dy) <= 48 ? 'rotate' : null;
}

export function drawTransform(
  g: CanvasRenderingContext2D,
  vp: Viewport,
  box: TransformBox,
  tip: { at: Point; text: string } | null,
) {
  const { center, frame, handles, top, knob } = controls(box, vp);
  g.save();
  g.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
  g.beginPath();
  g.save();
  g.translate(center.x, center.y);
  g.rotate(frame.rotation);
  g.rect(-frame.width / 2, -frame.height / 2, frame.width, frame.height);
  g.restore();
  g.moveTo(top.x, top.y);
  g.lineTo(knob.x, knob.y);
  if (Math.min(Math.abs(frame.width), Math.abs(frame.height)) >= 16) {
    g.moveTo(center.x - 4, center.y);
    g.lineTo(center.x + 4, center.y);
    g.moveTo(center.x, center.y - 4);
    g.lineTo(center.x, center.y + 4);
  }
  g.strokeStyle = 'rgba(255,255,255,.8)';
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = BLUE;
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = '#fff';
  for (const { p } of handles) {
    const x = Math.round(p.x) - 3.5,
      y = Math.round(p.y) - 3.5;
    g.fillRect(x, y, 7, 7);
    g.strokeRect(x, y, 7, 7);
  }
  g.beginPath();
  g.arc(knob.x, knob.y, 4, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  if (tip) {
    g.font = '12px sans-serif';
    const width = Math.ceil(g.measureText(tip.text).width) + 16;
    const x = Math.max(0, Math.min(vp.cssWidth - width, tip.at.x + 16));
    const y = Math.max(
      0,
      Math.min(vp.cssHeight - 24, tip.at.y < 40 ? tip.at.y + 16 : tip.at.y - 36),
    );
    g.fillStyle = 'rgba(24,24,24,.88)';
    g.fillRect(x, y, width, 24);
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(tip.text, x + 8, y + 12);
  }
  g.restore();
}

export function handleCursor(handle: ScaleHandle, box: TransformBox): string {
  const base = (SCALE_HANDLES.indexOf(handle) * Math.PI) / 4 + Math.PI / 4;
  const angle = Math.sign(box.width * box.height) * base + box.rotation;
  const names = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;
  return names[Math.round(angle / (Math.PI / 4)) & 3]!;
}
