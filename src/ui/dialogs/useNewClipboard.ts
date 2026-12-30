import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import {
  clipboardSnapshot,
  imageFileFromClipboard,
  pixelBlockFromBlob,
  readSystemPixels,
  type PixelBlock,
} from '../../app/clipboard';
import { clipboardErrorMessage } from '../../app/clipboardActions';
import { S } from '../../app/strings';

export function useNewClipboard(quick: boolean, accept: (pixels: PixelBlock) => void) {
  const internal = clipboardSnapshot()?.pixels;
  const pixels = shallowRef<PixelBlock>();
  const busy = ref(false);
  const message = ref('');
  let controller: AbortController | undefined;
  let untouched = true;

  function cancel() {
    untouched = false;
    controller?.abort();
    busy.value = false;
    pixels.value = undefined;
    message.value = '';
  }

  async function read(source?: Blob | PixelBlock, automatic = false) {
    cancel();
    controller = new AbortController();
    const { signal } = controller;
    busy.value = !automatic;
    try {
      const result = await (source instanceof Blob
        ? pixelBlockFromBlob(source)
        : (source ?? readSystemPixels(signal)));
      if (signal.aborted) return;
      pixels.value = result;
      accept(result);
    } catch (error) {
      if (!signal.aborted && !automatic) message.value = clipboardErrorMessage(error);
    } finally {
      if (!signal.aborted) busy.value = false;
    }
  }

  function paste(event: ClipboardEvent) {
    if (event.defaultPrevented) return;
    const file = imageFileFromClipboard(event.clipboardData);
    if (!file) {
      if (quick) message.value = S.errors.clipboardEmpty;
      return;
    }
    event.preventDefault();
    void read(file);
  }

  function drop(event: DragEvent) {
    const file = imageFileFromClipboard(event.dataTransfer);
    if (file) void read(file);
    else message.value = S.errors.clipboardUnsupported;
  }

  async function detect() {
    // 打开普通新建时不触发授权弹窗，也不覆盖已经编辑的尺寸。
    try {
      const permission = await navigator.permissions?.query({
        name: 'clipboard-read' as PermissionName,
      });
      if (permission?.state === 'granted' && untouched) await read(undefined, true);
    } catch {
      // 部分浏览器不支持查询，仍可由用户主动读取。
    }
  }

  onMounted(() => {
    window.addEventListener('paste', paste);
    if (quick) void read();
    else void detect();
  });
  onBeforeUnmount(() => {
    cancel();
    window.removeEventListener('paste', paste);
  });
  return { internal, pixels, busy, message, read, drop, cancel };
}
