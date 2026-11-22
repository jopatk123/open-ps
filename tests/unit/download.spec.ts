import { afterEach, describe, expect, it } from 'vitest';
import { isEmbeddedFrame, triggerDownload } from '../../src/export/download';

describe('下载', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('顶层窗口触发带 download 的锚点', () => {
    expect(isEmbeddedFrame()).toBe(false);
    const blob = new Blob(['hello'], { type: 'text/plain' });
    const clicked: string[] = [];
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click() {
      clicked.push(this.download);
    };
    try {
      expect(triggerDownload(blob, 'out.png')).toBe(true);
      expect(clicked).toEqual(['out.png']);
    } finally {
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });
});
