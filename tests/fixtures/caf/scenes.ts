type Rgba = readonly [number, number, number, number];

export function scene(
  width: number,
  height: number,
  background: (x: number, y: number) => Rgba,
  selection: (x: number, y: number) => boolean,
) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const expected = new Uint8ClampedArray(pixels.length);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const color = background(x, y);
      expected.set(color, i * 4);
      mask[i] = Number(selection(x, y));
      pixels.set(mask[i] ? [248, 7, 177, 255] : color, i * 4);
    }
  }
  return { width, height, pixels, mask, expected };
}
