import { S } from '../../app/strings';
const copy = S.adjustments;
import type { Adjustment } from '../../lib/adjustments/model';

export function fields(a: Adjustment, index: number) {
  function slider(
    label: string,
    value: number,
    write: (v: number) => void,
    min = -100,
    max = 100,
    reset = 0,
    step = 1,
    gradient = '',
  ) {
    return { label, value, min, max, reset, step, gradient, write };
  }
  switch (a.kind) {
    case 'brightnessContrast':
      return [
        slider(copy.brightness, a.brightness, (v) => (a.brightness = v), -150, 150),
        slider(copy.contrastLabel, a.contrast, (v) => (a.contrast = v), -50),
      ];
    case 'vibrance':
      return [
        slider(copy.vibrance, a.vibrance, (v) => (a.vibrance = v)),
        slider(copy.saturation, a.saturation, (v) => (a.saturation = v)),
      ];
    case 'colorBalance': {
      const t = a.tones[index]!;
      return copy.pairs.map((label, i) =>
        slider(
          label,
          t[i]!,
          (v) => (t[i] = v),
          -100,
          100,
          0,
          1,
          ['#19c5d2,#bbb,#ec433e', '#cb4baf,#bbb,#4cb756', '#e6d345,#bbb,#4671e9'][i],
        ),
      );
    }
    case 'hueSaturation': {
      const range = a.ranges[index - 1];
      return [
        slider(
          copy.hue,
          range?.[0] ?? a.hue,
          (v) => (range ? (range[0] = v) : (a.hue = v)),
          -180,
          180,
          0,
          1,
          'cyan,blue,magenta,red,yellow,lime,cyan',
        ),
        slider(copy.saturation, range?.[1] ?? a.saturation, (v) =>
          range ? (range[1] = v) : (a.saturation = v),
        ),
        slider(copy.lightness, range?.[2] ?? a.lightness, (v) =>
          range ? (range[2] = v) : (a.lightness = v),
        ),
      ];
    }
    case 'levels': {
      const t = a.channels[index]!;
      return [
        slider(copy.black, t[0], (v) => (t[0] = v), 0, t[2] - 1),
        slider(copy.gamma, t[1], (v) => (t[1] = v), 0.1, 10, 1, 0.01),
        slider(copy.white, t[2], (v) => (t[2] = v), t[0] + 1, 255, 255),
        slider(copy.outBlack, t[3], (v) => (t[3] = v), 0, 255),
        slider(copy.outWhite, t[4], (v) => (t[4] = v), 0, 255, 255),
      ];
    }
    default:
      return [];
  }
}
