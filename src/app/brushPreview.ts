import { CoverageMap } from '../tools/brush/CoverageMap';
import { walkStroke } from '../tools/brush/walkStroke';
import { scatterPoint, TIP_SIDE } from '../tools/brush/tip';
import type { BrushOptions } from '../tools/brush/options';

export function paintSample(canvas: HTMLCanvasElement, brush: BrushOptions) {
  const g = canvas.getContext('2d');
  if (!g) return;
  const { width, height } = canvas;
  const map = new CoverageMap({ x: 0, y: 0, width, height });
  const options = { ...brush, size: Math.min(brush.size, 32) };
  const stroke = { last: { x: 24, y: height / 2 }, size: options.size, carry: 0 };
  let index = 0;
  function stamp(p: { x: number; y: number }) {
    map.stamp(scatterPoint(p, options.size, brush.scatter, index++), options, null);
  }
  stamp(stroke.last);
  for (let x = 25; x <= width - 24; x++) {
    walkStroke(
      stroke,
      { x, y: height / 2 + 10 * Math.sin((2 * Math.PI * (x - 24)) / (width - 48)) },
      stamp,
      brush.spacing,
    );
  }
  const img = g.createImageData(width, height);
  for (let i = 0; i < map.data.length; i++)
    img.data[i * 4 + 3] = (map.data[i]! * brush.opacity) / 100;
  g.putImageData(img, 0, 0);
}

export async function loadTip(file: File) {
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TIP_SIDE;
  const g = canvas.getContext('2d')!;
  try {
    const scale = TIP_SIDE / Math.max(image.width, image.height);
    const w = image.width * scale,
      h = image.height * scale;
    g.drawImage(image, (TIP_SIDE - w) / 2, (TIP_SIDE - h) / 2, w, h);
  } finally {
    image.close();
  }
  const { data } = g.getImageData(0, 0, TIP_SIDE, TIP_SIDE);
  const tip = new Uint8Array(TIP_SIDE ** 2);
  for (let i = 0; i < tip.length; i++) {
    const j = i * 4;
    const light = (data[j]! + data[j + 1]! + data[j + 2]!) / 765;
    tip[i] = Math.round(data[j + 3]! * (1 - light));
  }
  if (!tip.some(Boolean)) throw new Error('empty tip');
  return tip;
}

export { defaultBrush, type BrushOptions } from '../tools/brush/options';
