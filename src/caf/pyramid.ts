export type FillImage = {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  mask: Uint8Array<ArrayBuffer>;
};

export type Level = FillImage & { holes: Int32Array };

export function makeLevel(image: FillImage): Level {
  let count = 0;
  for (const value of image.mask) if (value) count++;
  const holes = new Int32Array(count);
  let next = 0;
  for (let i = 0; i < image.mask.length; i++) {
    if (image.mask[i]) holes[next++] = i;
  }
  return { ...image, holes };
}

export function reduce(image: FillImage, scale: number, holeIf: 'any' | 'all' = 'any'): FillImage {
  const width = Math.ceil(image.width / scale);
  const height = Math.ceil(image.height / scale);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const yEnd = Math.min((y + 1) * scale, image.height);
    for (let x = 0; x < width; x++) {
      const xEnd = Math.min((x + 1) * scale, image.width);
      const i = y * width + x;
      let count = 0;
      let alpha = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = y * scale; sy < yEnd; sy++) {
        for (let sx = x * scale; sx < xEnd; sx++) {
          const p = sy * image.width + sx;
          if (image.mask[p]) {
            if (holeIf === 'any') mask[i] = 1;
            continue;
          }
          const offset = p * 4;
          const a = image.pixels[offset + 3]!;
          count++;
          alpha += a;
          r += image.pixels[offset]! * a;
          g += image.pixels[offset + 1]! * a;
          b += image.pixels[offset + 2]! * a;
        }
      }
      if (holeIf === 'all' && !count) mask[i] = 1;
      if (!count) continue;
      pixels[i * 4 + 3] = alpha / count;
      if (!alpha) continue;
      pixels[i * 4] = r / alpha;
      pixels[i * 4 + 1] = g / alpha;
      pixels[i * 4 + 2] = b / alpha;
    }
  }
  return { width, height, pixels, mask };
}

export function premultiply(pixels: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const result = pixels.slice();
  for (let i = 0; i < result.length; i += 4) {
    const alpha = result[i + 3]! / 255;
    for (let c = 0; c < 3; c++) result[i + c] = result[i + c]! * alpha;
  }
  return result;
}

export function unpremultiply(rgba: Uint8ClampedArray<ArrayBuffer>, holes: Int32Array): void {
  for (const p of holes) {
    const i = p * 4;
    const alpha = rgba[i + 3]!;
    for (let c = 0; c < 3; c++) rgba[i + c] = alpha ? (rgba[i + c]! * 255) / alpha : 0;
  }
}
