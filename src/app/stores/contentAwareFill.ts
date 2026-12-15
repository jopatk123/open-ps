import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import type { Document } from '../../document/Document';
import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import { prepareContentAwareFill } from '../contentAwareFill';
import { S } from '../strings';
import { useUiStore } from './ui';

export const useContentAwareFillStore = defineStore('contentAwareFill', {
  state: () => ({
    job: null as { controller: AbortController; progress: number } | null,
  }),

  actions: {
    async run(doc: Document) {
      const layer = doc.activeLayer;
      const { selection } = doc;
      if (this.job || !layer || layer.adjustment || layer.locked || !selection) return;

      const controller = markRaw(new AbortController());
      const { signal } = controller;
      this.job = { controller, progress: 0 };
      const cancel = () => {
        if (this.job?.controller === controller) this.cancel();
      };
      const stopListening = [
        doc.events.on('selection', cancel),
        doc.events.on('structure', cancel),
        doc.events.on('pixels', ({ layerId }) => {
          if (layerId === layer.id) cancel();
        }),
      ];
      try {
        const patch = await prepareContentAwareFill(layer, selection, signal, (value) => {
          if (this.job?.controller === controller) this.job.progress = value;
        });
        if (
          signal.aborted ||
          doc.activeLayer !== layer ||
          layer.locked ||
          doc.selection !== selection
        ) {
          return;
        }
        if (patch === 'no-source') {
          useUiStore().showToast(S.errors.cafNoSource);
        } else if (patch) {
          this.job = null;
          doc.execute(
            new PixelPatchCommand({
              ...patch,
              layerId: layer.id,
              label: S.commands['edit.contentAwareFill'],
              text: layer.text,
            }),
          );
        }
      } catch {
        if (!signal.aborted) useUiStore().showToast(S.errors.cafFailed);
      } finally {
        for (const stop of stopListening) stop();
        if (this.job?.controller === controller) this.job = null;
      }
    },

    cancel() {
      const job = this.job;
      this.job = null;
      job?.controller.abort();
    },
  },
});
