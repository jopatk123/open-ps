/** 嵌在 iframe（Toy）时 `window.top` 可能跨域抛错，一律视为嵌入。 */
export function isEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * 触发浏览器下载。iframe sandbox 可能静默失败，调用方应同时准备「右键另存为」预览。
 * 成功发出 click 返回 true，并不保证用户最终拿到文件。
 */
export function triggerDownload(blob: Blob, filename: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch {
    return false;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 2_000);
  }
}
