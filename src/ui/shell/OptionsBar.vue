<script setup lang="ts">
import { computed } from 'vue';
import { useShellStore, type SelectionMode, type TextAlign } from '../../app/stores/shell';
import { useUiStore } from '../../app/stores/ui';
import { LAYER_ORIGIN_MAX, LAYER_ORIGIN_MIN, useWorkspaceStore } from '../../app/stores/workspace';
import { fontLabel } from '../controls/fontLabel';
import { S } from '../../app/strings';
import { TOOLS } from '../../app/toolDefs';
import TransformOptions from './TransformOptions.vue';
import NumberField from '../controls/NumberField.vue';
import Icon from '../icons/Icon.vue';
import type { IconName } from '../icons/names';

import { useAppContext } from '../../app/commands/context';
import { COMMANDS, isEnabled } from '../../app/commands/registry';
const { ctx, runCommand } = useAppContext();
const fill = COMMANDS.find((c) => c.id === 'edit.contentAwareFill')!;
const fillForeground = COMMANDS.find((c) => c.id === 'edit.fillForeground')!;
const shell = useShellStore();
const ui = useUiStore();
const workspace = useWorkspaceStore();
const o = computed(() => shell.toolOptions);
const tool = computed(() => TOOLS.find((t) => t.id === shell.activeToolId) ?? TOOLS[0]!);

const featherOptions = computed(() =>
  tool.value.id === 'lasso' || tool.value.id === 'pen' ? o.value[tool.value.id] : o.value.marquee,
);
function setSelectionMode(mode: SelectionMode) {
  const id = tool.value.id;
  if (id === 'pen' || id === 'lasso' || id === 'marquee' || id === 'magicWand')
    o.value[id].mode = mode;
}
const dimensions = computed(() =>
  o.value.marquee.style === 'ratio' ? o.value.marquee.ratio : o.value.marquee.size,
);
function swapDimensions() {
  const d = dimensions.value;
  [d.x, d.y] = [d.y, d.x];
}

const hasWorkPath = computed(() => {
  void workspace.viewEpoch;
  return !!workspace.activeDocument()?.workPath;
});
function pathAction(action: 'clear' | 'resume' | 'hide') {
  const context = workspace.makeToolContext();
  if (context) workspace.toolManager.penTool()?.[action](context);
}

const maskVisible = computed(() => {
  void workspace.overlayEpoch;
  return workspace.activeView()?.showSelectionMask ?? false;
});
const selectionModes: Array<{ id: SelectionMode; icon: IconName; label: string }> = [
  { id: 'new', icon: 'selNew', label: S.options.selectionModes.new },
  { id: 'add', icon: 'selAdd', label: S.options.selectionModes.add },
  { id: 'subtract', icon: 'selSubtract', label: S.options.selectionModes.subtract },
  { id: 'intersect', icon: 'selIntersect', label: S.options.selectionModes.intersect },
];

const aligns: Array<{ id: TextAlign; icon: IconName; label: string }> = [
  { id: 'left', icon: 'alignLeft', label: S.options.alignLeft },
  { id: 'center', icon: 'alignCenter', label: S.options.alignCenter },
  { id: 'right', icon: 'alignRight', label: S.options.alignRight },
];

function liveMoveOffset() {
  void workspace.viewEpoch;
  const live = workspace.activeView()?.livePaint;
  return live?.type === 'moveLayer' ? live.offset : null;
}

const originEditable = computed(() => {
  const tab = workspace.activeSummary;
  if (!tab || tab.hasSelection || tab.selectedLayerIds.length > 1) return false;
  if (workspace.activeLayer?.locked || workspace.activeSummary?.focusedGroupId) return false;
  return !liveMoveOffset();
});

const textStyleLocked = computed(
  () => !workspace.textEditor && !!workspace.activeLayer?.locked && !!workspace.activeLayer?.isText,
);

const originX = computed(() => (workspace.activeLayer?.x ?? 0) + (liveMoveOffset()?.x ?? 0));
const originY = computed(() => (workspace.activeLayer?.y ?? 0) + (liveMoveOffset()?.y ?? 0));

const originTarget = computed(() => `${workspace.activeDocumentId}:${workspace.activeLayer?.id}`);
</script>

<template>
  <div
    class="options-bar"
    :data-tool="tool.id"
    :data-transform-session="workspace.transformSession ? '1' : '0'"
  >
    <button type="button" class="preset" :title="S.options.toolPreset" tabindex="-1">
      <Icon :name="tool.id" />
      <Icon name="chevronDown" :size="10" />
    </button>
    <span class="ps-sep-v" />

    <!-- 自由变换（菜单模式，覆盖当前工具选项） -->
    <template v-if="workspace.transformSession">
      <TransformOptions />
      <span class="spacer" />
      <button
        type="button"
        class="ps-icon-btn"
        :title="S.options.cancel"
        :aria-label="S.options.cancel"
        data-transform="cancel"
        @click="workspace.cancelToolSession()"
      >
        <Icon name="cancel" :size="18" />
      </button>
      <button
        type="button"
        class="ps-icon-btn"
        :title="S.options.commit"
        :aria-label="S.options.commit"
        data-transform="commit"
        @click="workspace.commitToolSession()"
      >
        <Icon name="commit" :size="18" />
      </button>
    </template>

    <!-- 移动工具 V -->
    <template v-else-if="tool.id === 'move'">
      <label class="ps-check"
        ><input v-model="o.move.autoSelect" type="checkbox" />{{ S.options.autoSelect }}</label
      >
      <label class="ps-check"
        ><input v-model="o.move.snap" type="checkbox" />{{ S.options.snap }}</label
      >
      <NumberField
        :key="`x:${originTarget}`"
        :model-value="originX"
        :label="S.options.positionX"
        :min="LAYER_ORIGIN_MIN"
        :max="LAYER_ORIGIN_MAX"
        :width="52"
        :disabled="!originEditable"
        @update:model-value="workspace.previewLayerOrigin('x', $event)"
        @change-end="workspace.commitLayerOrigin()"
      />
      <NumberField
        :key="`y:${originTarget}`"
        :model-value="originY"
        :label="S.options.positionY"
        :min="LAYER_ORIGIN_MIN"
        :max="LAYER_ORIGIN_MAX"
        :width="52"
        :disabled="!originEditable"
        @update:model-value="workspace.previewLayerOrigin('y', $event)"
        @change-end="workspace.commitLayerOrigin()"
      />
    </template>

    <template
      v-else-if="
        tool.id === 'marquee' || tool.id === 'lasso' || tool.id === 'magicWand' || tool.id === 'pen'
      "
    >
      <span class="group" role="radiogroup">
        <button
          v-for="m in selectionModes"
          :key="m.id"
          type="button"
          class="ps-icon-btn"
          :title="m.label"
          :aria-label="m.label"
          :aria-pressed="o[tool.id].mode === m.id"
          @click="setSelectionMode(m.id)"
        >
          <Icon :name="m.icon" :size="18" />
        </button>
      </span>
      <span class="ps-sep-v" />
      <template v-if="tool.id === 'marquee'">
        <span class="group" role="radiogroup" :aria-label="S.options.marqueeRect">
          <button
            type="button"
            class="ps-icon-btn"
            data-marquee-shape="rect"
            :title="S.options.marqueeRect"
            :aria-label="S.options.marqueeRect"
            :aria-pressed="o.marquee.shape === 'rect'"
            @click="o.marquee.shape = 'rect'"
          >
            <Icon name="selRect" :size="18" />
          </button>
          <button
            type="button"
            class="ps-icon-btn"
            data-marquee-shape="ellipse"
            :title="S.options.marqueeEllipse"
            :aria-label="S.options.marqueeEllipse"
            :aria-pressed="o.marquee.shape === 'ellipse'"
            @click="o.marquee.shape = 'ellipse'"
          >
            <Icon name="selEllipse" :size="18" />
          </button>
        </span>
        <select v-model="o.marquee.style" class="ps-select" :aria-label="S.options.marqueeStyle">
          <option value="normal">{{ S.options.normalStyle }}</option>
          <option value="ratio">{{ S.options.fixedRatio }}</option>
          <option value="fixed">{{ S.options.fixedSize }}</option>
        </select>
        <template v-if="o.marquee.style !== 'normal'">
          <NumberField
            v-model="dimensions.x"
            :label="S.options.marqueeWidth"
            :min="1"
            :max="32768"
            :width="58"
          />
          <button
            class="ps-btn"
            :title="S.options.swapDimensions"
            :aria-label="S.options.swapDimensions"
            @click="swapDimensions"
          >
            ⇄
          </button>
          <NumberField
            v-model="dimensions.y"
            :label="S.options.marqueeHeight"
            :min="1"
            :max="32768"
            :width="58"
          />
        </template>
      </template>
      <select
        v-if="tool.id === 'lasso'"
        v-model="o.lasso.polygon"
        class="ps-select"
        :aria-label="S.options.lassoType"
        @change="workspace.cancelToolSession()"
      >
        <option :value="false">{{ S.options.freeLasso }}</option>
        <option :value="true">{{ S.options.polygonLasso }}</option>
      </select>
      <template v-if="tool.id !== 'magicWand'">
        <NumberField
          v-model="featherOptions.feather"
          :label="S.options.feather"
          :min="0"
          :max="250"
          suffix=" px"
          :width="58"
        />
      </template>

      <template v-else>
        <NumberField
          v-model="o.magicWand.tolerance"
          :label="S.options.tolerance"
          :min="0"
          :max="255"
          :width="40"
        />
        <label class="ps-check"
          ><input v-model="o.magicWand.contiguous" type="checkbox" />{{
            S.options.contiguous
          }}</label
        >
        <label class="ps-check"
          ><input v-model="o.magicWand.antiAlias" type="checkbox" />{{ S.options.antiAlias }}</label
        >
        <label class="ps-check"
          ><input v-model="o.magicWand.allLayers" type="checkbox" />{{
            S.options.sampleAllLayers
          }}</label
        >
        <NumberField
          v-model="o.magicWand.expand"
          :label="S.options.fillExpand"
          :min="0"
          :max="10"
          suffix=" px"
          slider
        />
      </template>
      <!-- 钢笔工具 P -->
      <template v-if="tool.id === 'pen'">
        <button
          v-if="workspace.toolSession"
          class="ps-btn"
          type="button"
          @click="pathAction('hide')"
        >
          {{ S.options.newPath }}
        </button>
        <button
          v-if="hasWorkPath && !workspace.toolSession"
          type="button"
          class="ps-btn"
          @click="pathAction('resume')"
        >
          {{ S.options.editPath }}
        </button>
        <button type="button" class="ps-btn" :disabled="!hasWorkPath" @click="pathAction('clear')">
          {{ S.options.deletePath }}
        </button>
        <label class="ps-check"
          ><input v-model="o.pen.preview" type="checkbox" @change="workspace.bumpOverlay()" />{{
            S.options.previewPath
          }}</label
        >
        <label class="ps-check"
          ><input v-model="o.pen.antiAlias" type="checkbox" />{{ S.options.antiAlias }}</label
        >
        <button
          type="button"
          class="ps-btn"
          data-pen="make-selection"
          :disabled="!workspace.penCanSelect"
          @click="workspace.commitToolSession()"
        >
          {{ S.options.makeSelection }}
        </button>
        <button
          type="button"
          class="ps-btn"
          :disabled="
            !workspace.penCanSelect ||
            !workspace.activeLayer ||
            workspace.activeLayer.locked ||
            workspace.activeLayer.hasMask ||
            workspace.activeSummary?.selectedLayerIds.length !== 1 ||
            !!workspace.activeSummary?.focusedGroupId
          "
          :title="S.options.pathMaskTitle"
          @click="workspace.createMaskFromPath()"
        >
          {{ S.options.pathMask }}
        </button>
      </template>
    </template>
    <!-- 裁剪工具 C：提交/取消只在裁剪进行中可用 -->
    <template v-else-if="tool.id === 'crop'">
      <select
        v-model="shell.cropRatio"
        class="ps-select"
        :aria-label="S.workbench.cropRatio"
        @change="workspace.cancelCrop()"
      >
        <option :value="0">{{ S.workbench.free }}</option>
        <option :value="-1">{{ S.workbench.original }}</option>
        <option
          v-for="[w, h] in [
            [1, 1],
            [4, 3],
            [3, 4],
            [16, 9],
            [9, 16],
          ] as const"
          :key="w + '/' + h"
          :value="w / h"
        >
          {{ w }}:{{ h }}
        </option>
      </select>
      <span class="spacer" />
      <button
        type="button"
        class="ps-icon-btn"
        :disabled="!workspace.toolSession"
        :title="S.options.cancel"
        :aria-label="S.options.cancel"
        @click="workspace.cancelCrop()"
      >
        <Icon name="cancel" :size="18" />
      </button>
      <button
        type="button"
        class="ps-icon-btn"
        :disabled="!workspace.toolSession"
        :title="S.options.commit"
        :aria-label="S.options.commit"
        @click="workspace.commitCrop()"
      >
        <Icon name="commit" :size="18" />
      </button>
    </template>

    <!-- 画笔工具 B -->
    <template v-else-if="tool.id === 'brush' || tool.id === 'eraser'">
      <span
        v-if="tool.id === 'brush' && workspace.activeSummary?.editingMaskLayerId"
        class="group"
        role="group"
      >
        <button
          type="button"
          class="ps-icon-btn"
          :title="S.options.maskHide"
          :aria-label="S.options.maskHide"
          :aria-pressed="shell.activeBrush.maskMode === 'hide'"
          @click="shell.activeBrush.maskMode = 'hide'"
        >
          {{ S.options.maskHide }}
        </button>
        <button
          type="button"
          class="ps-icon-btn"
          :title="S.options.maskReveal"
          :aria-label="S.options.maskReveal"
          :aria-pressed="shell.activeBrush.maskMode === 'reveal'"
          @click="shell.activeBrush.maskMode = 'reveal'"
        >
          {{ S.options.maskReveal }}
        </button>
      </span>
      <NumberField
        v-model="shell.activeBrush.size"
        :label="S.options.size"
        :min="1"
        :max="1000"
        suffix=" px"
        :width="58"
      />
      <NumberField
        v-model="shell.activeBrush.hardness"
        :label="S.options.hardness"
        :min="0"
        :max="100"
        suffix="%"
        slider
      />
      <NumberField
        v-model="shell.activeBrush.opacity"
        :label="S.options.opacity"
        :min="1"
        :max="100"
        suffix="%"
        slider
      />
      <NumberField
        v-model="shell.activeBrush.flow"
        :label="S.brushPanel.flow"
        :min="1"
        :max="100"
        suffix="%"
        slider
      />
      <NumberField
        v-model="shell.activeBrush.smoothing"
        :label="S.brushPanel.smoothing"
        :min="0"
        :max="100"
        suffix="%"
        slider
      />
    </template>

    <!-- 吸管工具 I -->
    <template v-else-if="tool.id === 'eyedropper'">
      <label class="field">
        {{ S.options.sampleSize }}
        <select v-model="o.eyedropper.sampleSize" class="ps-select">
          <option value="point">{{ S.options.samplePoint }}</option>
          <option value="average3">{{ S.options.sampleAverage3 }}</option>
        </select>
      </label>
      <label class="field">
        {{ S.options.sample }}
        <select v-model="o.eyedropper.sample" class="ps-select">
          <option value="all">{{ S.options.sampleAllLayers }}</option>
          <option value="current">{{ S.options.sampleCurrentLayer }}</option>
        </select>
      </label>
    </template>

    <!-- 仿制工具 S -->
    <template v-else-if="tool.id === 'clone'">
      <NumberField
        v-model="o.clone.size"
        :label="S.options.size"
        :min="1"
        :max="1000"
        suffix=" px"
        :width="58"
      />
      <NumberField
        v-model="o.clone.hardness"
        :label="S.options.hardness"
        :min="0"
        :max="100"
        suffix="%"
        slider
      />
      <NumberField
        v-model="o.clone.opacity"
        :label="S.options.opacity"
        :min="1"
        :max="100"
        suffix="%"
        slider
      />
      <label class="ps-check"
        ><input v-model="o.clone.aligned" type="checkbox" />{{ S.options.aligned }}</label
      >
    </template>

    <!-- 油漆桶工具 G -->
    <template v-else-if="tool.id === 'fill'">
      <button
        type="button"
        class="color-swatch"
        :title="S.options.fillColor"
        :aria-label="S.options.fillColor"
        :style="{ backgroundColor: shell.foregroundColor }"
        @click="ui.openDialog('colorPicker')"
      />
      <NumberField
        v-model="o.fill.opacity"
        :label="S.options.opacity"
        :min="1"
        :max="100"
        suffix="%"
        slider
      />
      <NumberField
        v-model="o.fill.tolerance"
        slider
        :label="S.options.tolerance"
        :min="0"
        :max="255"
        :width="40"
      />
      <NumberField
        v-model="o.fill.expand"
        :label="S.options.fillExpand"
        :min="0"
        :max="10"
        suffix=" px"
        slider
      />
      <label class="ps-check"
        ><input v-model="o.fill.antiAlias" type="checkbox" />{{ S.options.antiAlias }}</label
      >
      <label class="ps-check"
        ><input v-model="o.fill.contiguous" type="checkbox" />{{ S.options.contiguous }}</label
      >
      <label class="ps-check" :title="S.options.fillSampleHint"
        ><input v-model="o.fill.allLayers" type="checkbox" />{{ S.options.sampleAllLayers }}</label
      >
    </template>

    <!-- 文字工具 T -->
    <template v-else-if="tool.id === 'text'">
      <select
        class="ps-select font"
        :aria-label="S.options.fontFamily"
        :title="S.options.fontFamily"
        :disabled="textStyleLocked"
        :value="o.text.fontFamily"
        @change="
          workspace.patchTextStyle({ fontFamily: ($event.target as HTMLSelectElement).value })
        "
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
      <NumberField
        :model-value="o.text.fontSize"
        :label="S.options.fontSize"
        :min="1"
        :max="1000"
        suffix=" px"
        :width="58"
        :disabled="textStyleLocked"
        @update:model-value="workspace.patchTextStyle({ fontSize: $event }, true)"
        @change-end="workspace.commitTextStyleGesture()"
      />
      <span class="ps-sep-v" />
      <span class="group" role="radiogroup">
        <button
          v-for="a in aligns"
          :key="a.id"
          type="button"
          class="ps-icon-btn"
          :title="a.label"
          :aria-label="a.label"
          :aria-pressed="o.text.align === a.id"
          :disabled="textStyleLocked"
          @click="workspace.patchTextStyle({ align: a.id })"
        >
          <Icon :name="a.icon" :size="18" />
        </button>
      </span>
      <span class="ps-sep-v" />
      <button
        type="button"
        class="color-swatch"
        :title="S.options.textColor"
        :aria-label="S.options.textColor"
        :style="{ backgroundColor: shell.foregroundColor }"
        :disabled="textStyleLocked"
        @click="ui.openDialog('textColorPicker')"
      />
      <button
        type="button"
        class="ps-icon-btn"
        :title="S.options.toggleCharacterPanel"
        :aria-label="S.options.toggleCharacterPanel"
        :aria-pressed="ui.characterPanelOpen"
        data-character="toggle"
        @click="ui.toggleCharacterPanel()"
      >
        <Icon name="characterPanel" :size="18" />
      </button>
      <span class="spacer" />
      <button
        type="button"
        class="ps-icon-btn"
        :disabled="!workspace.toolSession"
        :title="S.options.cancel"
        :aria-label="S.options.cancel"
        @click="workspace.cancelToolSession()"
      >
        <Icon name="cancel" :size="18" />
      </button>
      <button
        type="button"
        class="ps-icon-btn"
        :disabled="!workspace.toolSession"
        :title="S.options.commit"
        :aria-label="S.options.commit"
        @click="workspace.commitToolSession()"
      >
        <Icon name="commit" :size="18" />
      </button>
    </template>
    <template v-if="ctx.hasSelection && !workspace.toolSession">
      <span class="ps-sep-v" />
      <label class="ps-check"
        ><input
          type="checkbox"
          :checked="maskVisible"
          @change="workspace.toggleSelectionMask()"
        />{{ S.options.maskPreview }}</label
      >
      <button class="ps-btn" :disabled="!isEnabled(fill, ctx)" @click="runCommand(fill)">
        {{ fill.label }}
      </button>
      <button
        class="ps-btn"
        :disabled="!isEnabled(fillForeground, ctx)"
        @click="runCommand(fillForeground)"
      >
        {{ fillForeground.label }}
      </button>
      <button class="ps-btn" @click="workspace.deselect()">
        {{ S.commands['select.deselect'] }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.options-bar {
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
  display: flex;
  align-items: center;
  gap: 10px;
  height: var(--ps-optionsbar-h);
  padding: 0 8px 0 4px;
  background: var(--ps-chrome-gradient);
  border-top: 1px solid var(--ps-bevel-light);
  border-bottom: 1px solid var(--ps-bevel-dark);
  white-space: nowrap;
}

.options-bar > * {
  flex-shrink: 0;
}
.preset {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  height: 26px;
  padding: 0 2px 0 3px;
  border: 1px solid var(--ps-border);
  border-radius: 2px;
  background: var(--ps-button-gradient);
  cursor: default;
}

.preset + .ps-sep-v {
  margin: 4px 0;
}

.group {
  display: inline-flex;
  gap: 1px;
}

.field {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.font {
  width: 148px;
}

.hint {
  color: var(--ps-text-muted);
}

.color-swatch {
  width: 34px;
  height: 18px;
  padding: 0;
  border: 1px solid #fff;
  outline: 1px solid #555;
  cursor: default;
}

.spacer {
  flex: 1;
}
</style>
