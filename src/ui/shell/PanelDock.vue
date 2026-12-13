<script setup lang="ts">
import { S } from '../../app/strings';
import { useUiStore } from '../../app/stores/ui';
import CharacterPanel from '../panels/CharacterPanel.vue';
import LayersPanel from '../panels/LayersPanel.vue';

import { ref } from 'vue';
import HistoryPanel from '../panels/HistoryPanel.vue';
const historyOpen = ref(false);
const ui = useUiStore();
function resize(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture(e.pointerId);
}
function drag(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  if (el.hasPointerCapture(e.pointerId))
    ui.dockWidth = Math.round(
      Math.min(
        480,
        window.innerWidth - 300,
        Math.max(246, el.parentElement!.getBoundingClientRect().right - e.clientX),
      ),
    );
}
</script>

<template>
  <aside class="panel-dock" :class="{ collapsed: ui.dockCollapsed }">
    <button
      class="dock-header"
      :title="S.workbench.dock"
      :aria-label="S.workbench.dock"
      :aria-expanded="!ui.dockCollapsed"
      @click="ui.dockCollapsed = !ui.dockCollapsed"
    >
      {{ ui.dockCollapsed ? '«' : '»' }}
    </button>
    <div
      v-if="!ui.dockCollapsed"
      class="resize"
      :title="S.workbench.resize"
      @pointerdown.left="resize"
      @pointermove="drag"
    />

    <CharacterPanel v-if="ui.characterPanelOpen" />
    <button class="history-toggle" :aria-expanded="historyOpen" @click="historyOpen = !historyOpen">
      {{ historyOpen ? '▾' : '▸' }} {{ S.workbench.history }}
    </button>
    <HistoryPanel v-if="historyOpen" />
    <LayersPanel />
  </aside>
</template>

<style scoped>
.history-toggle {
  text-align: left;
  border: 0;
  border-bottom: 1px solid var(--ps-border);
  background: var(--ps-chrome-gradient);
  padding: 4px 8px;
}
.collapsed > :not(.dock-header) {
  display: none;
}
.resize {
  position: absolute;
  left: -3px;
  width: 6px;
  top: 0;
  bottom: 0;
  cursor: ew-resize;
  touch-action: none;
  z-index: 2;
}
.panel-dock {
  position: relative;
  display: flex;
  flex-direction: column;
  width: var(--ps-dock-w);
  min-height: 0;
  background: var(--ps-panel-bg);
  border-left: 1px solid var(--ps-border);
}

.dock-header {
  border: 0;
  color: white;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  height: var(--ps-panel-header-h);
  padding-right: 6px;
  background: var(--ps-panel-header-bg);
}
</style>
