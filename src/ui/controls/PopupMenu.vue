<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

export interface PopupMenuItem {
  id: string;
  label: string;
  disabled: boolean;
  separatorBefore: boolean;
}

const props = defineProps<{
  items: readonly PopupMenuItem[];
  x: number;
  y: number;
  label: string;
  exclude?: HTMLElement | null;
}>();

const emit = defineEmits<{
  activate: [id: string];
  close: [];
}>();

const root = ref<HTMLElement | null>(null);
const hot = ref(-1);
const pos = ref({ left: props.x, top: props.y });

const firstEnabled = computed(() => props.items.findIndex((item) => !item.disabled));

function moveHot(dir: 1 | -1) {
  const n = props.items.length;
  const start = hot.value >= 0 ? hot.value : dir > 0 ? -1 : n;
  for (let step = 1; step <= n; step++) {
    const i = (((start + dir * step) % n) + n) % n;
    const item = props.items[i];
    if (item && !item.disabled) {
      hot.value = i;
      return;
    }
  }
}

function activate(item: PopupMenuItem) {
  if (item.disabled) return;
  emit('activate', item.id);
}

function onKeydown(e: KeyboardEvent) {
  switch (e.key) {
    case 'Escape':
      emit('close');
      break;
    case 'ArrowDown':
      moveHot(1);
      break;
    case 'ArrowUp':
      moveHot(-1);
      break;
    case 'Enter': {
      const item = props.items[hot.value];
      if (item) activate(item);
      break;
    }
    default:
      return;
  }
  e.preventDefault();
  e.stopPropagation();
}

function onOutsidePointer(e: PointerEvent) {
  const target = e.target as Node;
  if (root.value?.contains(target) || props.exclude?.contains(target)) return;
  emit('close');
}

function clamp() {
  const el = root.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const left = Math.max(4, Math.min(props.x, window.innerWidth - rect.width - 4));
  const top = Math.max(4, Math.min(props.y, window.innerHeight - rect.height - 4));
  pos.value = { left, top };
}

function onWindowBlur() {
  emit('close');
}

onMounted(async () => {
  hot.value = firstEnabled.value;
  await nextTick();
  clamp();
  root.value?.focus();
  window.addEventListener('keydown', onKeydown, true);
  document.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('blur', onWindowBlur);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
  document.removeEventListener('pointerdown', onOutsidePointer, true);
  window.removeEventListener('blur', onWindowBlur);
});
</script>

<template>
  <ul
    ref="root"
    class="popup"
    role="menu"
    tabindex="-1"
    :aria-label="label"
    :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
  >
    <template v-for="(item, i) in items" :key="item.id">
      <li v-if="item.separatorBefore" class="separator" role="separator" />
      <li
        class="item"
        role="menuitem"
        :class="{ disabled: item.disabled, hot: hot === i }"
        :aria-disabled="item.disabled"
        :data-command="item.id"
        @pointerenter="hot = item.disabled ? -1 : i"
        @pointerleave="hot = -1"
        @click="activate(item)"
      >
        {{ item.label }}
      </li>
    </template>
  </ul>
</template>

<style scoped>
.popup {
  position: fixed;
  z-index: 200;
  min-width: 180px;
  margin: 0;
  padding: 2px;
  list-style: none;
  outline: none;
  border: 1px solid var(--ps-menu-border);
  background: var(--ps-menu-bg);
  box-shadow: var(--ps-menu-shadow);
}

.item {
  display: flex;
  align-items: center;
  height: 22px;
  padding: 0 12px 0 24px;
  white-space: nowrap;
  cursor: default;
}

.item.hot:not(.disabled) {
  color: var(--ps-highlight-text);
  background: var(--ps-highlight);
}

.item.disabled {
  color: var(--ps-text-disabled);
}

.separator {
  height: 1px;
  margin: 3px 2px 3px 24px;
  background: var(--ps-separator);
}
</style>
