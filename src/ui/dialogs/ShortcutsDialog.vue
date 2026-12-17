<script setup lang="ts">
import { COMMANDS } from '../../app/commands/registry';
import { formatShortcut } from '../../app/commands/shortcut';
import { TOOLS } from '../../app/toolDefs';
import { S } from '../../app/strings';
import { IS_MAC } from '../../lib/platform';
import Dialog from './Dialog.vue';
const emit = defineEmits<{ close: [] }>();
const rows = [
  ...TOOLS.map((t) => [t.label, t.key]),
  [S.options.maskPreview, 'Q'],
  [S.options.preciseCursor, 'Caps Lock'],
  ...COMMANDS.filter((c) => c.shortcuts?.length).map((c) => [
    c.label,
    c.shortcuts!.map((k) => formatShortcut(k, IS_MAC)).join(' / '),
  ]),
];
</script>
<template>
  <Dialog :title="S.workbench.help" @ok="emit('close')" @cancel="emit('close')">
    <div class="keys">
      <div v-for="[label, key] in rows" :key="label">
        {{ label }}<kbd>{{ key }}</kbd>
      </div>
    </div>
  </Dialog>
</template>
<style scoped>
.keys {
  columns: 2;
  column-gap: 24px;
  width: min(580px, 68vw);
  max-height: 65vh;
  overflow: auto;
}
.keys div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px;
  border-bottom: 1px solid #0002;
  break-inside: avoid;
}
kbd {
  background: #fff8;
  border: 1px solid #0003;
  border-radius: 3px;
  padding: 1px 4px;
}
</style>
