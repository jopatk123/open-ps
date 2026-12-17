import { mapAnchor, type PathAnchor, type WorkPath } from '../../document/workPath';
import type { ToolContext } from '../Tool';
import type { Hit } from './hitTest';
import { straightAnchor } from './path';

export function drawPath(
  g: CanvasRenderingContext2D,
  ctx: ToolContext,
  path: WorkPath,
  selected: number,
  hit: Hit | null,
  preview: boolean,
) {
  const { viewport: v } = ctx;
  const anchors = path.anchors.map((a) => mapAnchor(a, (p) => v.toScreen(p)));
  const first = anchors[0]!;
  const blue = '#1479ed';
  g.save();
  g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  g.setLineDash([]);
  g.lineJoin = 'round';
  function segment(a: PathAnchor, b: PathAnchor) {
    const c = a.outHandle ?? a.point,
      d = b.inHandle ?? b.point;
    g.bezierCurveTo(c.x, c.y, d.x, d.y, b.point.x, b.point.y);
  }
  g.beginPath();
  g.moveTo(first.point.x, first.point.y);
  for (let i = 1; i < anchors.length; i++) segment(anchors[i - 1]!, anchors[i]!);
  if (path.closed || hit?.kind === 'close') segment(anchors.at(-1)!, first);
  else if (preview && ctx.hover && !hit)
    segment(anchors.at(-1)!, straightAnchor(v.toScreen(ctx.hover)));
  g.strokeStyle = 'rgba(255,255,255,.85)';
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = blue;
  g.lineWidth = 1.4;
  g.stroke();
  const active = anchors[selected];
  if (active) {
    for (const h of [active.inHandle, active.outHandle]) {
      if (!h) continue;
      g.beginPath();
      g.moveTo(active.point.x, active.point.y);
      g.lineTo(h.x, h.y);
      g.stroke();
      g.beginPath();
      g.arc(h.x, h.y, 3, 0, Math.PI * 2);
      g.fillStyle = 'white';
      g.fill();
      g.stroke();
    }
  }
  anchors.forEach(({ point: p }, i) => {
    const hot = hit?.index === i && (hit.kind === 'anchor' || hit.kind === 'close');
    const size = hot ? 8 : 6;
    g.fillStyle = i === selected ? blue : 'white';
    g.strokeStyle = i === selected ? 'white' : blue;
    g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    g.strokeRect(p.x - size / 2, p.y - size / 2, size, size);
    if (hot && hit.kind === 'close') {
      g.beginPath();
      g.arc(p.x, p.y, 8, 0, 2 * Math.PI);
      g.strokeStyle = blue;
      g.stroke();
    }
  });
  g.restore();
}
