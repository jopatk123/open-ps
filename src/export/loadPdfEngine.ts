/** 隔离动态入口，便于测试 mock，且让 Vite 把 PDF.js 打进异步 chunk。 */
export function loadPdfEngine() {
  return import('./importPdf');
}
