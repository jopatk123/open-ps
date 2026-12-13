<script setup lang="ts">
import { ref, watch } from 'vue';
import { renameDocument } from '../../app/renameDocument';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import Icon from '../icons/Icon.vue';

const workspace = useWorkspaceStore();

function focusName(el: unknown) {
  if (el instanceof HTMLInputElement && el !== document.activeElement) {
    el.focus();
    el.select();
  }
}
const editing = ref('');
const name = ref('');
const strip = ref<HTMLElement>();
function finish() {
  if (!editing.value) return;
  renameDocument(workspace.documentOf(editing.value), name.value);
  editing.value = '';
}
function pick(e: Event) {
  const select = e.target as HTMLSelectElement;
  activateTab(select.value);
  select.blur();
}
watch(
  () => workspace.activeDocumentId,
  () =>
    strip.value
      ?.querySelector('.active')
      ?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }),
  { flush: 'post' },
);
function activateTab(id: typeof workspace.activeDocumentId) {
  if (id === workspace.activeDocumentId) return;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  workspace.activateTab(id);
}
</script>

<template>
  <div class="strip">
    <div ref="strip" class="tabs" role="tablist">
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
        <input
          v-if="editing === tab.id"
          v-model="name"
          :ref="
            (el) => {
              focusName(el);
            }
          "
          :aria-label="S.workbench.rename"
          @blur="finish"
          @keydown.enter="!$event.isComposing && finish()"
          @keydown.esc="editing = ''"
        />
        <span
          v-else
          class="title"
          @dblclick="
            editing = tab.id;
            name = tab.name;
          "
          >{{ tab.title }}</span
        >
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
    <select
      v-if="workspace.summaries.length > 1"
      :aria-label="S.workbench.documents"
      :value="workspace.activeDocumentId"
      @change="pick"
    >
      <option v-for="tab in workspace.summaries" :key="tab.id" :value="tab.id">
        {{ tab.title }}
      </option>
    </select>
  </div>
</template>
<style scoped>
.strip {
  display: flex;
  flex: none;
  background: var(--ps-tabstrip-bg);
}
select {
  width: 23px;
  background: var(--ps-chrome-bg);
  border: 1px solid var(--ps-border);
}
input {
  width: 140px;
  min-width: 0;
  height: 18px;
}
.tabs {
  display: flex;
  align-items: flex-end;
  gap: 1px;
  height: var(--ps-tabs-h);
  padding: 0 0 0 1px;
  flex: 1;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  background: var(--ps-tabstrip-bg);
  border-bottom: 1px solid var(--ps-border);
}

.tab {
  min-width: 96px;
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
