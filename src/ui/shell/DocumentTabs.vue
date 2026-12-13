<script setup lang="ts">
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import Icon from '../icons/Icon.vue';

const workspace = useWorkspaceStore();

function activateTab(id: typeof workspace.activeDocumentId) {
  if (id === workspace.activeDocumentId) return;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  workspace.activateTab(id);
}
</script>

<template>
  <div class="tabs" role="tablist">
    <div
      v-for="tab in workspace.summaries"
      :key="tab.id"
      class="tab"
      role="tab"
      :data-document-tab="tab.id"
      :class="{ active: tab.id === workspace.activeDocumentId }"
      :aria-selected="tab.id === workspace.activeDocumentId"
      :title="tab.title"
      @auxclick.middle.prevent="workspace.requestCloseTab(tab.id)"
      @pointerdown.left="activateTab(tab.id)"
    >
      <span class="title">{{ tab.title }}</span>
      <button
        type="button"
        class="close"
        :title="S.tabs.close"
        :aria-label="S.tabs.close"
        @pointerdown.stop
        @click="workspace.requestCloseTab(tab.id)"
      >
        <Icon name="close" :size="12" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  align-items: flex-end;
  gap: 1px;
  height: var(--ps-tabs-h);
  padding: 0 0 0 1px;
  overflow: hidden;
  background: var(--ps-tabstrip-bg);
  border-bottom: 1px solid var(--ps-border);
}

.tab {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 320px;
  height: calc(var(--ps-tabs-h) - 2px);
  padding: 0 4px 0 10px;
  border: 1px solid var(--ps-border);
  border-bottom: none;
  border-radius: 3px 3px 0 0;
  background: var(--ps-tab-bg);
  color: var(--ps-text-muted);
  cursor: default;
}

.tab.active {
  height: calc(var(--ps-tabs-h) - 1px);
  margin-bottom: -1px;
  color: var(--ps-text);
  background: var(--ps-tab-active-bg);
}

.tab[data-layer-drag-hover] {
  box-shadow: inset 0 2px var(--ps-highlight);
  color: var(--ps-text);
}

.title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  padding: 0;
  color: var(--ps-text-muted);
  border: 1px solid transparent;
  border-radius: 2px;
  background: transparent;
}

.close:hover {
  color: var(--ps-text);
  border-color: var(--ps-bevel-dark);
  background: var(--ps-chrome-bg-light);
}
</style>
