<script setup lang="ts">
import { S } from '../../app/strings';
import { computed, ref } from 'vue';
import { useAppContext } from '../../app/commands/context';
import { COMMANDS, isEnabled } from '../../app/commands/registry';
import type { CommandId } from '../../app/strings';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore } from '../../app/stores/workspace';
import PopupMenu from '../controls/PopupMenu.vue';
const { ctx, runCommand } = useAppContext();
const ui = useUiStore();
const workspace = useWorkspaceStore();
const at = ref<{ x: number; y: number } | null>(null);
function open(e: MouseEvent) {
  if (
    e.altKey ||
    ui.isModalOpen ||
    workspace.toolSession ||
    e.target instanceof HTMLTextAreaElement
  )
    return;
  e.preventDefault();
  at.value = { x: e.clientX, y: e.clientY };
  ui.canvasMenuOpen = true;
}
function close() {
  at.value = null;
  ui.canvasMenuOpen = false;
}
function activate(id: string) {
  close();
  const cmd = COMMANDS.find((c) => c.id === id);
  if (cmd) runCommand(cmd);
}
const items = computed(() => {
  const ids: CommandId[] = !ctx.value.hasDocument
    ? ['file.open', 'file.new', 'file.newFromClipboard']
    : ctx.value.hasSelection
      ? [
          'edit.contentAwareFill',
          'layer.duplicate',
          'select.feather',
          'select.modify',
          'select.inverse',
          'select.deselect',
        ]
      : [
          'edit.freeTransform',
          'layer.duplicate',
          'layer.new',
          'select.all',
          'view.fitToWindow',
          'view.actualPixels',
        ];
  return ids.map((id) => {
    const c = COMMANDS.find((c) => c.id === id)!;
    return {
      id,
      label: ctx.value.hasSelection && id === 'layer.duplicate' ? S.workbench.copyLayer : c.label,
      disabled: !isEnabled(c, ctx.value),
      separatorBefore: id === 'select.deselect' || id === 'view.fitToWindow',
    };
  });
});
defineExpose({ open });
</script>
<template>
  <PopupMenu
    v-if="at"
    :x="at.x"
    :y="at.y"
    :label="S.workbench.actions"
    :items="items"
    @activate="activate"
    @close="close"
  />
</template>
