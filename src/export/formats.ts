export type ExportFormat = 'png' | 'jpeg' | 'webp';

export const EXPORT_MIME: Record<ExportFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export const EXPORT_EXT: Record<ExportFormat, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/x-ms-bmp',
]);

export function extensionOf(fileName: string): string {
  const base = fileName.replace(/^.*[/\\]/, '');
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot + 1).toLowerCase();
}

export function isSupportedImageFile(file: { name: string; type?: string }): boolean {
  const type = file.type?.toLowerCase() ?? '';
  if (type && IMAGE_TYPES.has(type)) return true;
  return IMAGE_EXTS.has(extensionOf(file.name));
}

export function documentNameFromFileName(fileName: string): string {
  const base = fileName.replace(/^.*[/\\]/, '').trim();
  const ext = extensionOf(base);
  if (!ext) return base || 'image';
  const stem = base.slice(0, -(ext.length + 1)).trim();
  return stem || 'image';
}

export function exportFileName(name: string, format: ExportFormat): string {
  const ext = EXPORT_EXT[format];
  const trimmed = name.trim() || 'export';
  const stripped = trimmed.replace(/\.(png|jpe?g|webp)$/i, '').trim() || 'export';
  return `${stripped}.${ext}`;
}

export function encoderQuality(quality: number): number {
  const q = Number.isFinite(quality) ? quality : 90;
  return Math.max(0.01, Math.min(1, Math.round(q) / 100));
}
