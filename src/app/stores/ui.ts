import type { FilterParams } from '../filterSession';
import { defineStore } from 'pinia';
import type { PdfImportChoice, PdfInspect } from '../../export/pdfTypes';
import type { ExportFormat } from '../../export/formats';
import type { GroupId, LayerId } from '../../lib/id';
import type { DialogId, MenuId } from '../commands/types';

export interface LayerMenuState {
  source: 'panel' | 'context';
  layerId: LayerId | null;
  groupId?: GroupId | null;
  x: number;
  y: number;
}

const TOAST_MS = 2400;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastSeq = 0;

export interface ConfirmRequest {
  title: string;
  message: string;
  okText?: string;
  onSave?: () => void;
  onOk: () => void;
  onCancel?: () => void;
  alternative?: { label: string; onSelect: () => void };
}

export interface PdfImportRequest extends PdfInspect {
  working: boolean;
  progress: number;
  onConfirm: (choice: PdfImportChoice) => Promise<void>;
  onCancel: () => void;
}

/** 界面状态：打开的菜单、模态对话框、确认框、提示条。 */
export const useUiStore = defineStore('ui', {
  state: () => ({
    adjustmentMenu: null as { x: number; y: number } | null,
    adjustmentCollapsed: false,
    canvasMenuOpen: false,
    openMenu: null as MenuId | null,
    layerMenu: null as LayerMenuState | null,
    dialog: null as DialogId | null,
    confirm: null as ConfirmRequest | null,
    pdfImport: null as PdfImportRequest | null,
    toast: null as { id: number; message: string } | null,
    characterPanelOpen: false,
    panelsHidden: false,
    dockCollapsed: false,
    dockWidth: 250,
    scale: 100,
    exportFormat: 'png' as Exclude<ExportFormat, 'ops'>,
    exportQuality: 90,
    lastEffect: null as Extract<FilterParams, { kind: 'gaussianBlur' | 'sharpen' }> | null,
    repeating: false,
    closeAfterSave: false,
    preferredExportFormat: null as ExportFormat | null,
  }),

  getters: {
    isModalOpen: (state) =>
      state.dialog !== null || state.confirm !== null || state.pdfImport !== null,
    isMenuOpen: (state) =>
      !!state.adjustmentMenu ||
      state.canvasMenuOpen ||
      state.openMenu !== null ||
      state.layerMenu !== null,
  },

  actions: {
    setOpenMenu(id: MenuId | null) {
      this.openMenu = id;
      if (id !== null) this.layerMenu = null;
    },
    openLayerMenu(menu: LayerMenuState) {
      this.openMenu = null;
      this.layerMenu = menu;
    },
    closeLayerMenu() {
      this.layerMenu = null;
    },
    openDialog(id: DialogId) {
      this.openMenu = null;
      this.layerMenu = null;
      this.dialog = id;
    },
    closeDialog() {
      this.dialog = null;
      this.closeAfterSave = false;
      this.repeating = false;
    },
    askConfirm(req: ConfirmRequest) {
      this.openMenu = null;
      this.layerMenu = null;
      this.confirm = req;
    },
    acceptConfirm() {
      const req = this.confirm;
      this.confirm = null;
      req?.onOk();
    },
    cancelConfirm() {
      const req = this.confirm;
      this.confirm = null;
      req?.onCancel?.();
    },
    chooseConfirmAlternative() {
      const alternative = this.confirm?.alternative;
      if (!alternative) return;
      this.confirm = null;
      alternative.onSelect();
    },
    beginPdfImport(req: Omit<PdfImportRequest, 'working' | 'progress'>) {
      this.openMenu = null;
      this.layerMenu = null;
      this.pdfImport = { ...req, working: false, progress: 0 };
    },
    setPdfImportWorking(working: boolean, progress = 0) {
      if (!this.pdfImport) return;
      this.pdfImport.working = working;
      this.pdfImport.progress = progress;
    },
    clearPdfImport() {
      this.pdfImport = null;
    },
    setCharacterPanelOpen(open: boolean) {
      this.characterPanelOpen = open;
    },
    toggleCharacterPanel() {
      this.characterPanelOpen = !this.characterPanelOpen;
    },
    togglePanels() {
      this.panelsHidden = !this.panelsHidden;
    },
    setPanelsHidden(hidden: boolean) {
      this.panelsHidden = hidden;
    },
    showToast(message: string) {
      this.toast = { id: ++toastSeq, message };
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        this.toast = null;
      }, TOAST_MS);
    },
  },
});
