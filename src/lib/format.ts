export function formatByteSize(bytes: number, units: { unknown: string; bytes: string }): string {
  if (!Number.isFinite(bytes) || bytes < 0) return units.unknown;
  if (bytes < 1024) return `${Math.round(bytes)} ${units.bytes}`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    const digits = kb < 10 ? 1 : 0;
    return `${kb.toFixed(digits)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
