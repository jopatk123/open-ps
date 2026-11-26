import type { ToolContext } from '../Tool';
import type { SnapEdge } from './snapToCanvas';

const GUIDE = '#00ffff';

export function drawSnapGuides(
  g: CanvasRenderingContext2D,
  ctx: ToolContext,
  edges: readonly SnapEdge[],
): void {
  if (edges.length === 0) return;
  const vp = ctx.viewport;
  g.save();
  g.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
  g.strokeStyle = GUIDE;
  g.lineWidth = 1;
  g.setLineDash([]);
  for (const edge of edges) {
    g.beginPath();
    if (edge === 'left' || edge === 'right') {
      const x = vp.toScreen({ x: edge === 'left' ? 0 : ctx.doc.width, y: 0 }).x + 0.5;
      g.moveTo(x, 0);
      g.lineTo(x, vp.cssHeight);
    } else {
      const y = vp.toScreen({ x: 0, y: edge === 'top' ? 0 : ctx.doc.height }).y + 0.5;
      g.moveTo(0, y);
      g.lineTo(vp.cssWidth, y);
    }
    g.stroke();
  }
  g.restore();
}
