<script setup lang="ts">
import { S } from '../../app/strings';
import { IS_MAC } from '../../lib/platform';
import { useUiStore } from '../../app/stores/ui';
const ui = useUiStore();
</script>
<template>
  <section class="welcome" @dblclick.self="ui.openDialog('open')">
    <div @dblclick.self="ui.openDialog('open')">
      <strong>open-ps</strong>
      <p>{{ S.workbench.drop }}</p>
      <button class="ps-btn" @click="ui.openDialog('open')">{{ S.workbench.open }}</button>
      <button class="ps-btn" @click="ui.openDialog('new')">{{ S.workbench.create }}</button>
      <p>{{ S.workbench.paste(IS_MAC ? '⌘V' : 'Ctrl+V') }}</p>
    </div>
  </section>
</template>
<style scoped>
.welcome {
  position: absolute;
  inset: var(--ps-tabs-h) 0 0;
  display: grid;
  place-items: center;
  text-align: center;
  color: #303030;
}
.welcome div {
  padding: 28px 44px;
  border: 1px dashed #686868;
  border-radius: 6px;
  background: #ffffff21;
}
strong {
  font-size: 24px;
  letter-spacing: 1px;
}
strong,
p {
  pointer-events: none;
}
button {
  margin: 5px;
}
</style>
