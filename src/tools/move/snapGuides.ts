import type { ToolContext } from '../Tool';
import type { SnapEdge } from './snapToCanvas';

export interface Guide {
  axis: 'x' | 'y';
  value: number;
}

export function drawGuides(
  g: CanvasRenderingContext2D,
  ctx: ToolContext,
  guides: readonly Guide[],
  color: string,
) {
  if (!guides.length) return;
  const vp = ctx.viewport;
  g.save();
  g.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
  g.strokeStyle = color;
  g.lineWidth = 1;
  g.setLineDash([]);
  g.beginPath();
  for (const { axis, value } of guides) {
    const pos = Math.floor(vp.toScreen({ x: value, y: value })[axis]) + 0.5;
    if (axis === 'x') {
      g.moveTo(pos, 0);
      g.lineTo(pos, vp.cssHeight);
    } else {
      g.moveTo(0, pos);
      g.lineTo(vp.cssWidth, pos);
    }
  }
  g.stroke();
  g.restore();
}

export function drawSnapGuides(
  g: CanvasRenderingContext2D,
  ctx: ToolContext,
  edges: readonly SnapEdge[],
) {
  const guides = edges.map((edge): Guide =>
    edge === 'left' || edge === 'right'
      ? { axis: 'x', value: edge === 'left' ? 0 : ctx.doc.width }
      : { axis: 'y', value: edge === 'top' ? 0 : ctx.doc.height },
  );
  drawGuides(g, ctx, guides, '#00ffff');
}
