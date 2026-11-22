import type { Viewport } from '../canvas/Viewport';
import type { Document } from '../document/Document';
import type { Selection } from '../document/Selection';
import type { RGBA } from '../lib/color';
import type { Point } from '../lib/geometry';

export type ToolId =
  | 'move'
  | 'marquee'
  | 'magicWand'
  | 'crop'
  | 'brush'
  | 'eyedropper'
  | 'pen'
  | 'clone'
  | 'fill'
  | 'text';

export type MarqueeMode = 'new' | 'add' | 'subtract' | 'intersect';

export interface ToolOptionsSnapshot {
  marquee: { mode: MarqueeMode };
}

export interface ToolPointerEvent {
  doc: Point;
  screen: Point;
  pressure: number;
  buttons: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
}

export interface ToolContext {
  doc: Document;
  viewport: Viewport;
  options: ToolOptionsSnapshot;
  foreground: RGBA;
  spaceDown: boolean;
  requestRender(): void;
  requestOverlay(): void;
  panBy(dx: number, dy: number): void;
  commitSelection(
    next: Selection | null,
    kind: 'replace' | 'add' | 'subtract' | 'intersect' | 'move' | 'deselect',
  ): void;
}

export interface Tool {
  readonly id: ToolId;
  cursor(ctx: ToolContext): string;
  busy(): boolean;
  activate?(ctx: ToolContext): void;
  deactivate?(ctx: ToolContext): void;
  pointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  pointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  pointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  drawOverlay?(g: CanvasRenderingContext2D, ctx: ToolContext): void;
}

export class IdleTool implements Tool {
  constructor(readonly id: ToolId) {}
  cursor(): string {
    return 'default';
  }
  busy(): boolean {
    return false;
  }
}
