<script setup lang="ts">
import { useUiStore } from '../../app/stores/ui';
import Dialog from './Dialog.vue';

const ui = useUiStore();
</script>

<template>
  <Dialog
    v-if="ui.confirm"
    :title="ui.confirm.title"
    @ok="ui.acceptConfirm()"
    @cancel="ui.cancelConfirm()"
  >
    <p class="message">{{ ui.confirm.message }}</p>
  </Dialog>
</template>

<style scoped>
.message {
  width: 280px;
  margin: 4px 0 8px;
  line-height: 1.5;
}
</style>
