export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} 字节`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    const digits = kb < 10 ? 1 : 0;
    return `${kb.toFixed(digits)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
