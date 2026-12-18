<script setup lang="ts">
import { S } from '../../app/strings';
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
    :ok-text="ui.confirm.onSave ? S.workbench.save : ui.confirm.okText"
    @ok="accept"
    @cancel="ui.cancelConfirm()"
  >
    <p class="message">{{ ui.confirm.message }}</p>
    <template #aside>
      <button v-if="ui.confirm.onSave" class="ps-btn" data-discard @click="ui.acceptConfirm()">
        {{ S.workbench.discard }}
      </button>
      <button
        v-else-if="ui.confirm.alternative"
        type="button"
        class="ps-btn"
        @click="ui.chooseConfirmAlternative()"
      >
        {{ ui.confirm.alternative.label }}
      </button>
    </template>
  </Dialog>
</template>

<style scoped>
.message {
  width: 320px;
  margin: 4px 0 8px;
  line-height: 1.5;
}
</style>
