import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import type { Document } from '../../document/Document';
import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import { commitFillLayer } from '../fillLayer';
import { morphSelection } from '../../filters/morphology';
import { prepareContentAwareFill } from '../contentAwareFill';
import { S } from '../strings';
import { useUiStore } from './ui';

export const useContentAwareFillStore = defineStore('contentAwareFill', {
  state: () => ({
    expand: false,
    result: null as null | {
      docId: string;
      revision: number;
      sourceId: string;
      layerId: string;
      expand: boolean;
    },
    job: null as { controller: AbortController; progress: number } | null,
  }),

  actions: {
    async run(doc: Document, mode: 'direct' | 'layer' | 'retry' = 'direct') {
      const { activeLayer: target, selection } = doc;
      const retry = mode === 'retry' ? this.result : null;
      if (
        mode === 'retry' &&
        (!retry ||
          retry.docId !== doc.id ||
          retry.revision !== doc.history.revision ||
          retry.layerId !== target?.id)
      )
        return;
      const layer = retry ? doc.layerById(retry.sourceId) : target;
      const expand = retry?.expand ?? this.expand;
      const newLayer = mode !== 'direct';
      if (!target || target.locked) return;
      if (this.job || !layer || layer.locked || !selection) return;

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
          if (layerId === layer.id || layerId === target.id) cancel();
        }),
      ];
      try {
        const patch = await prepareContentAwareFill(
          layer,
          expand ? morphSelection(selection, 'expand', 2) : selection,
          signal,
          (value) => {
            if (this.job?.controller === controller) this.job.progress = value;
          },
          { newLayer, seed: retry ? Math.floor(Math.random() * 0xffffffff) + 1 : undefined },
        );
        if (
          signal.aborted ||
          doc.activeLayer !== target ||
          layer.locked ||
          doc.selection !== selection
        ) {
          return;
        }
        if (patch === 'no-source') {
          useUiStore().showToast(S.errors.cafNoSource);
        } else if (patch) {
          this.job = null;
          if (newLayer) {
            const output = commitFillLayer(doc, patch, retry ? target : undefined);
            this.result = {
              docId: doc.id,
              revision: doc.history.revision,
              sourceId: layer.id,
              layerId: output.id,
              expand,
            };
            return;
          }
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
