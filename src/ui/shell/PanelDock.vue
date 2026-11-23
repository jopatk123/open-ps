<script setup lang="ts">
import { useUiStore } from '../../app/stores/ui';
import CharacterPanel from '../panels/CharacterPanel.vue';
import LayersPanel from '../panels/LayersPanel.vue';

const ui = useUiStore();
</script>

<template>
  <aside class="panel-dock">
    <div class="dock-header" aria-hidden="true"><span /><span /></div>
    <CharacterPanel v-if="ui.characterPanelOpen" />
    <LayersPanel />
  </aside>
</template>

<style scoped>
.panel-dock {
  display: flex;
  flex-direction: column;
  width: var(--ps-dock-w);
  min-height: 0;
  background: var(--ps-panel-bg);
  border-left: 1px solid var(--ps-border);
}

.dock-header {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  height: var(--ps-panel-header-h);
  padding-right: 6px;
  background: var(--ps-panel-header-bg);
}

.dock-header span {
  width: 3px;
  height: 3px;
  border-top: 1px solid #c8c8c8;
  border-right: 1px solid #c8c8c8;
  transform: rotate(45deg);
}
</style>
