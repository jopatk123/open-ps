<script setup lang="ts">
import { S } from '../../app/strings';
import { computed, ref } from 'vue';
import { useAppContext } from '../../app/commands/context';
import { COMMANDS, isEnabled } from '../../app/commands/registry';
import type { CommandId } from '../../app/strings';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore } from '../../app/stores/workspace';
import PopupMenu from '../controls/PopupMenu.vue';
import { layersAtScreen } from '../../app/canvasSession';
import { useShellStore } from '../../app/stores/shell';
import BrushPopup from './BrushPopup.vue';
const shell = useShellStore();
const hits = ref<ReturnType<typeof layersAtScreen>>([]);
const brush = ref(false);
const { ctx, runCommand } = useAppContext();
const ui = useUiStore();
const workspace = useWorkspaceStore();
const at = ref<{ x: number; y: number } | null>(null);
function open(e: MouseEvent) {
  if (
    e.altKey ||
    ui.isModalOpen ||
    (workspace.toolSession && !workspace.transformSession) ||
    e.target instanceof HTMLTextAreaElement
  )
    return;
  e.preventDefault();
  const host = e.target instanceof Element ? e.target.closest('.canvas-host') : null;
  const rect = host?.getBoundingClientRect();
  brush.value =
    !workspace.transformSession &&
    !!host &&
    !ctx.value.hasSelection &&
    ['brush', 'clone', 'eraser'].includes(shell.activeToolId);
  hits.value =
    !workspace.transformSession && rect && shell.activeToolId === 'move' && !ctx.value.hasSelection
      ? layersAtScreen(workspace, { x: e.clientX - rect.left, y: e.clientY - rect.top })
      : [];
  at.value = { x: e.clientX, y: e.clientY };
  ui.canvasMenuOpen = true;
}
function close() {
  at.value = null;
  ui.canvasMenuOpen = false;
}
const transformActions = [
  'right90',
  'left90',
  'halfTurn',
  'flipX',
  'flipY',
  'reset',
  'commit',
  'cancel',
] as const;
function activate(id: string) {
  close();
  if (workspace.transformSession) {
    const action = transformActions.find((a) => a === id);
    if (action === 'commit') workspace.commitToolSession();
    else if (action === 'cancel') workspace.cancelToolSession();
    else if (action) workspace.editTransform(action);
    return;
  }
  if (id.startsWith('pick:')) {
    workspace.selectLayer(id.slice(5));
    return;
  }
  const cmd = COMMANDS.find((c) => c.id === id);
  if (cmd) runCommand(cmd);
}
const items = computed(() => {
  if (workspace.transformSession)
    return transformActions.map((id) => ({
      id,
      label: S.transform[id],
      disabled: false,
      separatorBefore: id === 'flipX' || id === 'reset' || id === 'commit',
    }));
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
  const layers = hits.value.map((layer) => ({
    id: 'pick:' + layer.id,
    label: layer.name,
    disabled: false,
    separatorBefore: false,
  }));
  return [
    ...layers,
    ...ids.map((id) => {
      const c = COMMANDS.find((c) => c.id === id)!;
      return {
        id,
        label: ctx.value.hasSelection && id === 'layer.duplicate' ? S.workbench.copyLayer : c.label,
        disabled: !isEnabled(c, ctx.value),
        separatorBefore: id === 'select.deselect' || id === 'view.fitToWindow',
      };
    }),
  ];
});
defineExpose({ open });
</script>
<template>
  <BrushPopup v-if="at && brush" :x="at.x" :y="at.y" @close="close" />
  <PopupMenu
    v-else-if="at"
    :x="at.x"
    :y="at.y"
    :label="S.workbench.actions"
    :items="items"
    @activate="activate"
    @close="close"
  />
</template>
