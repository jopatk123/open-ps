<script setup lang="ts">
import { useUiStore } from '../../app/stores/ui';
import Dialog from './Dialog.vue';

const ui = useUiStore();
function accept() {
  const save = ui.confirm?.onSave;
  if (!save) return ui.acceptConfirm();
  ui.confirm = null;
  save();
}
</script>

<template>
  <Dialog
    v-if="ui.confirm"
    :title="ui.confirm.title"
    :ok-text="ui.confirm.onSave ? '保存工程' : ui.confirm.okText"
    @ok="accept"
    @cancel="ui.cancelConfirm()"
  >
    <p class="message">{{ ui.confirm.message }}</p>
    <template v-if="ui.confirm.onSave" #aside
      ><button class="ps-btn" data-discard @click="ui.acceptConfirm()">直接关闭</button></template
    ></Dialog
  >
</template>

<style scoped>
.message {
  width: 320px;
  margin: 4px 0 8px;
  line-height: 1.5;
}
</style>
