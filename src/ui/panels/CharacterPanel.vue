<script setup lang="ts">
import { computed } from 'vue';
import { autoLeadingPx } from '../../app/textStyleSession';
import { useShellStore } from '../../app/stores/shell';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { fontLabel } from '../controls/fontLabel';
import { S } from '../../app/strings';
import TextEffectsPanel from './TextEffectsPanel.vue';
import NumberField from '../controls/NumberField.vue';
import Icon from '../icons/Icon.vue';

const shell = useShellStore();
const ui = useUiStore();
const workspace = useWorkspaceStore();
const t = computed(() => shell.toolOptions.text);
const C = S.character;

const leadingValue = computed(
  () => t.value.leadingPx ?? autoLeadingPx(t.value.fontSize, t.value.scaleY),
);

function patch<K extends keyof typeof t.value>(
  key: K,
  value: (typeof t.value)[K],
  gesture = false,
) {
  workspace.patchTextStyle({ [key]: value }, gesture);
}

const styleLocked = computed(
  () => !workspace.textEditor && !!workspace.activeLayer?.locked && !!workspace.activeLayer?.isText,
);

const toggles = [
  { key: 'fauxBold', icon: 'fauxBold', label: C.fauxBold },
  { key: 'fauxItalic', icon: 'fauxItalic', label: C.fauxItalic },
  { key: 'allCaps', icon: 'allCaps', label: C.allCaps },
  { key: 'underline', icon: 'underline', label: C.underline },
  { key: 'strikethrough', icon: 'strikethrough', label: C.strikethrough },
] as const;
</script>

<template>
  <section class="character-panel" data-keep-text-session :aria-label="C.panelTitle">
    <div class="panel-tabs">
      <span class="panel-tab active">{{ C.panelTitle }}</span>
      <button
        type="button"
        class="panel-icon"
        :title="C.reset"
        :aria-label="C.reset"
        data-character="reset"
        :disabled="styleLocked"
        @click="workspace.resetCharacterStyle()"
      >
        <Icon name="resetCharacter" :size="14" />
      </button>
      <button
        type="button"
        class="panel-icon"
        :title="C.close"
        :aria-label="C.close"
        data-character="close"
        @click="ui.setCharacterPanelOpen(false)"
      >
        <Icon name="close" :size="12" />
      </button>
    </div>

    <div class="body">
      <label class="font-row">
        {{ S.options.fontFamily }}
        <select
          class="ps-select"
          :aria-label="S.options.fontFamily"
          :disabled="styleLocked"
          :value="t.fontFamily"
          @change="patch('fontFamily', ($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="f in S.fonts"
            :key="f.value"
            :value="f.value"
            :style="{ fontFamily: f.value }"
          >
            {{ fontLabel(f) }}
          </option>
        </select>
      </label>

      <div class="grid">
        <NumberField
          :model-value="t.fontSize"
          :label="C.fontSize"
          icon="fontSize"
          :min="1"
          :max="1000"
          suffix=" px"
          :width="52"
          :disabled="styleLocked"
          @update:model-value="patch('fontSize', $event, true)"
          @change-end="workspace.commitTextStyleGesture()"
        />
        <span class="leading">
          <NumberField
            :model-value="leadingValue"
            :label="C.leading"
            icon="leading"
            :min="1"
            :max="2000"
            suffix=" px"
            :width="52"
            :disabled="styleLocked"
            @update:model-value="patch('leadingPx', $event, true)"
            @change-end="workspace.commitTextStyleGesture()"
          />
          <button
            type="button"
            class="auto"
            :aria-pressed="t.leadingPx == null"
            :title="C.leadingAuto"
            :disabled="styleLocked"
            @click="patch('leadingPx', t.leadingPx == null ? Math.min(2000, leadingValue) : null)"
          >
            {{ C.leadingAuto }}
          </button>
        </span>
        <NumberField
          :model-value="t.tracking"
          :label="C.tracking"
          icon="tracking"
          :min="-1000"
          :max="1000"
          :width="52"
          :disabled="styleLocked"
          @update:model-value="patch('tracking', $event, true)"
          @change-end="workspace.commitTextStyleGesture()"
        />
        <button
          type="button"
          class="swatch"
          :title="C.color"
          :aria-label="C.color"
          :style="{ backgroundColor: shell.foregroundColor }"
          data-character="color"
          :disabled="styleLocked"
          @click="ui.openDialog('textColorPicker')"
        />
        <NumberField
          :model-value="t.scaleY"
          :label="C.scaleY"
          icon="scaleY"
          :min="10"
          :max="1000"
          suffix="%"
          :width="52"
          :disabled="styleLocked"
          @update:model-value="patch('scaleY', $event, true)"
          @change-end="workspace.commitTextStyleGesture()"
        />
        <NumberField
          :model-value="t.scaleX"
          :label="C.scaleX"
          icon="scaleX"
          :min="10"
          :max="1000"
          suffix="%"
          :width="52"
          :disabled="styleLocked"
          @update:model-value="patch('scaleX', $event, true)"
          @change-end="workspace.commitTextStyleGesture()"
        />
      </div>

      <div class="toggles" role="group">
        <button
          v-for="item in toggles"
          :key="item.key"
          type="button"
          class="ps-icon-btn"
          :title="item.label"
          :aria-label="item.label"
          :aria-pressed="t[item.key]"
          :data-character="item.key"
          :disabled="styleLocked"
          @click="patch(item.key, !t[item.key])"
        >
          <Icon :name="item.icon" :size="16" />
        </button>
      </div>
      <TextEffectsPanel :locked="styleLocked" />
    </div>
  </section>
</template>

<style scoped>
.character-panel {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 65vh;
  overflow: auto;
  border-bottom: 1px solid var(--ps-border);
  background: var(--ps-panel-bg);
}

.panel-tabs {
  display: flex;
  align-items: flex-end;
  height: var(--ps-panel-tab-h);
  padding-left: 2px;
  background: var(--ps-panel-tabstrip-bg);
  border-bottom: 1px solid var(--ps-border);
}

.panel-tab {
  display: flex;
  align-items: center;
  height: calc(var(--ps-panel-tab-h) - 2px);
  margin-bottom: -1px;
  padding: 0 12px;
  border: 1px solid var(--ps-border);
  border-bottom: none;
  border-radius: 2px 2px 0 0;
  background: var(--ps-panel-bg);
  font-weight: bold;
}

.panel-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin: 0 2px 1px 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ps-text-muted);
}

.panel-icon:first-of-type {
  margin-left: auto;
}

.body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
}

.font-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.font-row .ps-select {
  flex: 1;
  min-width: 0;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 8px;
  align-items: center;
}

.leading {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.auto {
  height: var(--ps-control-h);
  padding: 0 4px;
  border: 1px solid var(--ps-input-border);
  background: var(--ps-button-gradient);
  font-size: var(--ps-font-size-small);
}

.auto[aria-pressed='true'] {
  background: var(--ps-button-gradient-active);
}

.swatch {
  width: 34px;
  height: 18px;
  justify-self: start;
  padding: 0;
  border: 1px solid #fff;
  outline: 1px solid #555;
}

.toggles {
  display: flex;
  gap: 2px;
}
</style>
