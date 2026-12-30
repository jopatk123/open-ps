<script setup lang="ts">
import { useUiStore } from '../../app/stores/ui';
import CanvasSizeDialog from './CanvasSizeDialog.vue';
import ColorPickerDialog from './ColorPickerDialog.vue';
import ShortcutsDialog from './ShortcutsDialog.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import DuplicateToDialog from './DuplicateToDialog.vue';
import ExportDialog from './ExportDialog.vue';
import FilterDialog from './FilterDialog.vue';
import ImageSizeDialog from './ImageSizeDialog.vue';
import FeatherDialog from './FeatherDialog.vue';
import ModifySelectionDialog from './ModifySelectionDialog.vue';
import NewDialog from './NewDialog.vue';
import ImportPdfDialog from './ImportPdfDialog.vue';
import OpenDialog from './OpenDialog.vue';

const ui = useUiStore();
</script>

<template>
  <div :inert.attr="ui.pdfImport ? true : undefined">
    <NewDialog v-if="ui.dialog === 'new'" @close="ui.closeDialog()" />
    <NewDialog v-else-if="ui.dialog === 'clipboard'" quick @close="ui.closeDialog()" />
    <OpenDialog v-else-if="ui.dialog === 'open'" @close="ui.closeDialog()" />
    <ExportDialog v-else-if="ui.dialog === 'export'" @close="ui.closeDialog()" />
    <ColorPickerDialog
      v-else-if="ui.dialog === 'colorPicker' || ui.dialog === 'textColorPicker'"
      :key="ui.dialog"
      :for-text="ui.dialog === 'textColorPicker'"
      @close="ui.closeDialog()"
    />
    <FeatherDialog v-else-if="ui.dialog === 'featherSelection'" @close="ui.closeDialog()" />
    <ModifySelectionDialog v-else-if="ui.dialog === 'modifySelection'" @close="ui.closeDialog()" />
    <CanvasSizeDialog v-else-if="ui.dialog === 'canvasSize'" @close="ui.closeDialog()" />
    <ImageSizeDialog v-else-if="ui.dialog === 'imageSize'" @close="ui.closeDialog()" />
    <DuplicateToDialog v-else-if="ui.dialog === 'duplicateTo'" @close="ui.closeDialog()" />
    <FilterDialog
      v-else-if="ui.dialog === 'gaussianBlur'"
      kind="gaussianBlur"
      @close="ui.closeDialog()"
    />
    <FilterDialog v-else-if="ui.dialog === 'sharpen'" kind="sharpen" @close="ui.closeDialog()" />
    <FilterDialog
      v-else-if="ui.dialog === 'brightnessContrast'"
      kind="brightnessContrast"
      @close="ui.closeDialog()"
    />
    <FilterDialog
      v-else-if="ui.dialog === 'hueSaturation'"
      kind="hueSaturation"
      @close="ui.closeDialog()"
    />
    <ShortcutsDialog v-if="ui.dialog === 'shortcuts'" @close="ui.closeDialog()" /><ConfirmDialog />
  </div>
  <ImportPdfDialog />
</template>
