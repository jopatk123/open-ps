/**
 * Workspace store 与外提协调模块共用的宿主形状，避免循环依赖。
 */
import type { Document } from '../document/Document';
import type { DocumentId, GroupId, LayerId } from '../lib/id';
import type { Point } from '../lib/geometry';
import type { RGBA } from '../lib/color';
import type { TextEditorSession, ToolContext } from '../tools/Tool';
import type { ToolManager } from '../tools/ToolManager';
import type { TextStyleGesture } from './textStyleSession';
import type { DocumentView } from './documentView';
import type { DocumentSummary } from './stores/workspaceSummary';

export type OpacityGesture = {
  documentId: DocumentId;
  layerId: LayerId;
  before: { id: LayerId; opacity: number }[];
};
export type OriginGesture = {
  documentId: DocumentId;
  layerId: LayerId;
  beforeX: number;
  beforeY: number;
};

export interface WorkspaceHost {
  summaries: DocumentSummary[];
  readonly activeSummary: DocumentSummary | undefined;
  activeDocumentId: DocumentId | '';
  nextUntitled: number;
  documents: Map<DocumentId, Document>;
  views: Map<DocumentId, DocumentView>;
  unsubscribers: Map<DocumentId, () => void>;
  opacityGesture: OpacityGesture | null;
  originGesture: OriginGesture | null;
  viewEpoch: number;
  overlayEpoch: number;
  canvasCursor: string;
  hostCssWidth: number;
  hostCssHeight: number;
  hostDpr: number;
  toolManager: ToolManager;
  hoverScreen: Point | null;
  toolSession: boolean;
  penCanSelect: boolean;
  transformSession: boolean;
  textEditor: TextEditorSession | null;
  filterSession: { doc: { id: DocumentId }; layer: { locked: boolean } } | null;
  textStyleGesture: TextStyleGesture | null;
  suggestedUntitledName: string;

  documentOf(id: DocumentId): Document | undefined;
  activeDocument(): Document | undefined;
  activeView(): DocumentView | undefined;
  activateTab(id: DocumentId): void;
  closeDocument(id: DocumentId): void;
  attachDocument(doc: Document): void;
  replaceSummary(id: DocumentId): void;
  bumpView(): void;
  bumpOverlay(): void;
  refreshCursor(): void;
  makeToolContext(): ToolContext | null;
  sampleColor(docX: number, docY: number): RGBA | null;
  cancelCanvasPointer(pointerId?: number): void;
  cancelToolSession(): void;
  commitToolSession(): void;
  syncTool(): void;
  commitLayerOpacity(): void;
  commitLayerOrigin(): void;
  commitTextStyleGesture(): void;
  syncTextStyleFromActiveLayer(): void;
  cancelFilter(): void;
  confirmRasterization(then: () => void, rasterize: boolean): boolean;
  ensureRasterized(then: () => void): boolean;
  rasterizeActiveLayer(): void;
  selectLayer(layerId: LayerId, mode?: 'exclusive' | 'toggle' | 'range'): void;
  selectGroup(groupId: GroupId): void;
  panBy(dx: number, dy: number): void;
}
