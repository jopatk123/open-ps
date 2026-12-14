import { serializeBrush, restoreBrush } from './brushPreferences';
import { restoreTextPreset } from './textPresets';
import { watch } from 'vue';
import { normalizeHex } from '../lib/color';
import { PALETTE_SIZE, useShellStore } from './stores/shell';
import { useUiStore } from './stores/ui';

function restorePalette(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const colors = new Set<string>();
  for (const item of value) {
    const hex = typeof item === 'string' && normalizeHex(item);
    if (hex) colors.add(hex);
    if (colors.size === PALETTE_SIZE) break;
  }
  return [...colors];
}

const key = 'open-ps.preferences.v1';
export function usePreferences() {
  const shell = useShellStore();
  const ui = useUiStore();
  const { brush, clone, magicWand, fill, marquee } = shell.toolOptions;
  const fields = () => ({
    transformLinked: shell.transformLinked,
    transformSnap: shell.transformSnap,
    recentColors: shell.recentColors,
    favoriteColors: shell.favoriteColors,
    savedTextStyle: shell.savedTextStyle,
    brushSettings: serializeBrush(brush),
    eraserSettings: serializeBrush(shell.eraserBrush),
    separateEraser: shell.separateEraser,
    brushSize: brush.size,
    brushHardness: brush.hardness,
    brushOpacity: brush.opacity,
    cloneSize: clone.size,
    cloneHardness: clone.hardness,
    cloneOpacity: clone.opacity,
    wandTolerance: magicWand.tolerance,
    fillTolerance: fill.tolerance,
    feather: marquee.feather,
    format: ui.exportFormat,
    quality: ui.exportQuality,
    scale: ui.scale,
  });
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved) {
      function restore(
        name: keyof ReturnType<typeof fields>,
        fallback: number,
        min: number,
        max: number,
      ) {
        const n = saved[name];
        return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
      }
      if (typeof saved.transformSnap === 'boolean') shell.transformSnap = saved.transformSnap;
      if (typeof saved.transformLinked === 'boolean') shell.transformLinked = saved.transformLinked;
      shell.savedTextStyle = restoreTextPreset(saved.savedTextStyle);
      shell.recentColors = restorePalette(saved.recentColors);
      shell.favoriteColors = restorePalette(saved.favoriteColors);
      brush.size = restore('brushSize', brush.size, 1, 1000);
      brush.hardness = restore('brushHardness', brush.hardness, 0, 100);
      brush.opacity = restore('brushOpacity', brush.opacity, 1, 100);
      restoreBrush(brush, saved.brushSettings);
      restoreBrush(shell.eraserBrush, saved.eraserSettings);
      shell.separateEraser = saved.separateEraser === true;
      clone.size = restore('cloneSize', clone.size, 1, 1000);
      clone.hardness = restore('cloneHardness', clone.hardness, 0, 100);
      clone.opacity = restore('cloneOpacity', clone.opacity, 1, 100);
      magicWand.tolerance = restore('wandTolerance', magicWand.tolerance, 0, 255);
      fill.tolerance = restore('fillTolerance', fill.tolerance, 0, 255);
      marquee.feather = restore('feather', marquee.feather, 0, 250);
      if (['png', 'jpeg', 'webp', 'pdf'].includes(saved.format)) ui.exportFormat = saved.format;
      ui.exportQuality = restore('quality', 90, 0, 100);
      if ([100, 115, 125].includes(saved.scale)) ui.scale = saved.scale;
    }
  } catch {
    /* 嵌入窗口可能不允许访问本地存储。 */
  }
  watch(fields, (value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 本次会话仍保留设置。 */
    }
  });
}
