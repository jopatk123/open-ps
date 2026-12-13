import { premultiply, type Level } from './pyramid';

export type Synthesis = {
  level: Level;
  matches: Int32Array;
  guide: Uint8ClampedArray<ArrayBuffer>;
};

// Use nine samples from a 5×5 patch. Adjacent samples near the center also
// compare edge direction, where a color-only match can break thin lines.
const SAMPLE_X = [0, -1, 1, 0, 0, -2, 2, -2, 2];
const SAMPLE_Y = [0, 0, 0, -1, 1, -2, -2, 2, 2];
const GRADIENT_PAIRS = [
  [1, 2],
  [3, 4],
  [5, 6],
  [7, 8],
  [5, 7],
  [6, 8],
] as const;

function sourceCenters(level: Level) {
  const { width, height, mask } = level;
  const valid = new Uint8Array(mask.length);
  let centers: number[] = [];
  // Relax the patch size when the surviving context is only a narrow strip.
  for (let radius = 2; radius >= 0; radius--) {
    centers = [];
    for (let y = radius; y < height - radius; y++) {
      for (let x = radius; x < width - radius; x++) {
        const center = y * width + x;
        let usable = true;
        for (let dy = -radius; dy <= radius && usable; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            if (mask[center + dy * width + dx]) {
              usable = false;
              break;
            }
          }
        }
        if (usable) {
          valid[center] = 1;
          centers.push(center);
        }
      }
    }
    if (centers.length) return { valid, centers, radius };
  }
  return { valid, centers, radius: 0 };
}

function freshRandom(seed?: number): () => number {
  let state = seed || 0x3c6ef372;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function vote(
  level: Level,
  source: Uint8ClampedArray,
  guide: Uint8ClampedArray,
  matches: Int32Array,
  scores: Float32Array,
  radius: number,
) {
  const { width, height, holes, mask } = level;
  for (const p of holes) {
    const x = p % width;
    const y = (p / width) | 0;
    let total = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      if (y + dy < 0 || y + dy >= height) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        if (x + dx < 0 || x + dx >= width) continue;
        const delta = dy * width + dx;
        const q = p + delta;
        if (!mask[q]) continue;
        const sample = (matches[q]! - delta) * 4;
        const spatial = dx === 0 && dy === 0 ? 2 : 1;
        const weight = spatial / (1 + scores[q]! / 280);
        r += source[sample]! * weight;
        g += source[sample + 1]! * weight;
        b += source[sample + 2]! * weight;
        a += source[sample + 3]! * weight;
        total += weight;
      }
    }
    const offset = p * 4;
    guide[offset] = r / total;
    guide[offset + 1] = g / total;
    guide[offset + 2] = b / total;
    guide[offset + 3] = a / total;
  }
}

export function synthesize(
  level: Level,
  coarse: Synthesis | undefined,
  onProgress: (value: number) => void,
  seed?: number,
): Synthesis {
  const { width, height, mask, holes, pixels } = level;
  const { valid, centers, radius } = sourceCenters(level);
  const source = premultiply(pixels);
  const guide = source.slice();
  const matches = new Int32Array(mask.length);
  const scores = new Float32Array(mask.length);
  const random = freshRandom(seed);
  const sampleCount = radius === 2 ? 9 : radius === 1 ? 5 : 1;
  let unknownWeight = 0;
  let x = 0;
  let y = 0;
  let target = 0;
  let best = 0;
  let bestScore = 0;

  const score = (candidate: number): number => {
    const sx = candidate % width;
    const sy = (candidate / width) | 0;
    let sum = 0;
    let weightSum = 0;
    for (let j = 0; j < sampleCount; j++) {
      const dx = SAMPLE_X[j]!;
      const dy = SAMPLE_Y[j]!;
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      const delta = dy * width + dx;
      const p = target + delta;
      const weight = mask[p] ? unknownWeight : 2;
      if (!weight) continue;
      const from = (candidate + delta) * 4;
      const to = p * 4;
      for (let c = 0; c < 4; c++) {
        const diff = guide[to + c]! - source[from + c]!;
        sum += weight * diff * diff;
      }
      weightSum += weight;
    }
    for (const [a, b] of GRADIENT_PAIRS) {
      if (b >= sampleCount) break;
      const ax = SAMPLE_X[a]!;
      const ay = SAMPLE_Y[a]!;
      const bx = SAMPLE_X[b]!;
      const by = SAMPLE_Y[b]!;
      if (
        x + Math.min(ax, bx) < 0 ||
        x + Math.max(ax, bx) >= width ||
        y + Math.min(ay, by) < 0 ||
        y + Math.max(ay, by) >= height
      )
        continue;
      const first = ay * width + ax;
      const second = by * width + bx;
      if (mask[target + first] || mask[target + second]) continue;
      const p = (target + first) * 4;
      const q = (target + second) * 4;
      const s = (candidate + first) * 4;
      const t = (candidate + second) * 4;
      for (let c = 0; c < 4; c++) {
        const gradient = guide[p + c]! - guide[q + c]! - (source[s + c]! - source[t + c]!);
        sum += 0.45 * gradient * gradient;
      }
    }
    const distance = (Math.abs(sx - x) + Math.abs(sy - y)) / Math.max(width, height);
    return (weightSum ? sum / weightSum : 0) + 24 * distance;
  };

  const tryMatch = (sx: number, sy: number) => {
    if (sx < 0 || sx >= width || sy < 0 || sy >= height) return;
    const candidate = sy * width + sx;
    if (!valid[candidate] || candidate === best) return;
    const cost = score(candidate);
    if (cost < bestScore) {
      best = candidate;
      bestScore = cost;
    }
  };

  if (coarse) {
    for (const p of holes) {
      const px = p % width;
      const py = (p / width) | 0;
      const coarseX = px >> 1;
      const coarseY = py >> 1;
      const q = coarseY * coarse.level.width + coarseX;
      const match = coarse.matches[q]!;
      const sx = px + 2 * ((match % coarse.level.width) - coarseX);
      const sy = py + 2 * (((match / coarse.level.width) | 0) - coarseY);
      const candidate = sy * width + sx;
      if (sx >= 0 && sx < width && sy >= 0 && sy < height && valid[candidate]) {
        matches[p] = candidate;
      } else {
        matches[p] = centers[Math.floor(random() * centers.length)]!;
      }
      for (let c = 0; c < 4; c++) {
        guide[p * 4 + c] = coarse.guide[q * 4 + c]!;
      }
    }
  } else {
    for (const p of holes) matches[p] = centers[Math.floor(random() * centers.length)]!;
  }

  const passes = coarse ? 3 : 5;
  for (let pass = 0; pass < passes; pass++) {
    unknownWeight = pass === 0 && !coarse ? 0 : 0.35;
    const direction = pass % 2 === 0 ? 1 : -1;
    for (let step = 0; step < holes.length; step++) {
      target = holes[direction === 1 ? step : holes.length - step - 1]!;
      x = target % width;
      y = (target / width) | 0;
      best = matches[target]!;
      bestScore = score(best);
      const neighborX = x - direction;
      if (neighborX >= 0 && neighborX < width && mask[target - direction]) {
        const q = matches[target - direction]!;
        tryMatch((q % width) + direction, (q / width) | 0);
      }
      const neighborY = y - direction;
      if (neighborY >= 0 && neighborY < height && mask[target - direction * width]) {
        const q = matches[target - direction * width]!;
        tryMatch(q % width, ((q / width) | 0) + direction);
      }
      const global = centers[Math.floor(random() * centers.length)]!;
      tryMatch(global % width, (global / width) | 0);
      // Refine the upscaled field locally. Global candidates still allow escape.
      let range = coarse ? 16 : Math.max(width, height);
      while (range >= 1) {
        const sx = (best % width) + Math.round((random() * 2 - 1) * range);
        const sy = ((best / width) | 0) + Math.round((random() * 2 - 1) * range);
        tryMatch(sx, sy);
        range >>= 1;
      }
      matches[target] = best;
      scores[target] = bestScore;
    }
    vote(level, source, guide, matches, scores, Math.min(radius, 1));
    onProgress((pass + 1) / passes);
  }

  return { level, matches, guide };
}
