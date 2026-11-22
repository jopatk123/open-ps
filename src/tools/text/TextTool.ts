import { AddLayerCommand } from '../../document/history/commands/AddLayerCommand';
import {
  ReplaceSurfaceCommand,
  snapshotSurface,
} from '../../document/history/commands/ReplaceSurfaceCommand';
import { Layer, type TextSource } from '../../document/Layer';
import { LayerSurfaceSizeError } from '../../document/ops/canvasGeometry';
import { layerRect } from '../../document/ops/floatPixels';
import { renderText, TEXT_PAD, textSurfaceOrigin } from '../../document/ops/renderText';
import type { LayerId } from '../../lib/id';
import type { Point } from '../../lib/geometry';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';

type Session =
  | { kind: 'new'; anchor: Point; content: string }
  | {
      kind: 'edit';
      anchor: Point;
      content: string;
      layerId: LayerId;
      before: TextSource;
    };

export class TextTool implements Tool {
  readonly id = 'text' as const;
  #session: Session | null = null;

  cursor(): string {
    return 'text';
  }

  busy(): boolean {
    return false;
  }

  editing(): boolean {
    return this.#session !== null;
  }

  deactivate(ctx: ToolContext): void {
    this.commit(ctx);
    this.cancel(ctx);
  }

  commitSession(ctx: ToolContext): void {
    this.commit(ctx);
  }

  cancelSession(ctx: ToolContext): void {
    this.cancel(ctx);
  }

  setContent(content: string, ctx: ToolContext): void {
    if (!this.#session) return;
    this.#session = { ...this.#session, content };
    ctx.setTextEditor({ content, anchor: this.#session.anchor });
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.#session) this.commit(ctx);
    if (this.#session) return;
    const hit = hitTextLayer(ctx, e.doc);
    if (hit) {
      this.#beginEdit(hit, ctx);
      return;
    }
    this.#session = { kind: 'new', anchor: { x: e.doc.x, y: e.doc.y }, content: '' };
    this.#publish(ctx, true);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (!this.#session) return false;
    if (e.code === 'Escape') {
      this.cancel(ctx);
      return true;
    }
    const enter = e.code === 'Enter' || e.code === 'NumpadEnter';
    if (enter && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      this.commit(ctx);
      return true;
    }
    return false;
  }

  commit(ctx: ToolContext): boolean {
    const session = this.#session;
    if (!session) return false;
    const source = currentSource(session.content, ctx);
    const layer = session.kind === 'edit' ? ctx.doc.layerById(session.layerId) : undefined;
    if (session.kind === 'edit') {
      const before = session.before;
      const sameColor =
        source.color.r === before.color.r &&
        source.color.g === before.color.g &&
        source.color.b === before.color.b;
      if (sameColor) source.color.a = before.color.a;
      if (
        !layer ||
        (source.content === before.content &&
          source.fontFamily === before.fontFamily &&
          source.fontSizePx === before.fontSizePx &&
          source.align === before.align &&
          sameColor)
      ) {
        this.cancel(ctx);
        return false;
      }
    } else if (!source.content.trim()) {
      this.cancel(ctx);
      return false;
    }

    let rendered: ReturnType<typeof renderText>;
    try {
      rendered = renderText(source);
    } catch (error) {
      if (!(error instanceof LayerSurfaceSizeError)) throw error;
      ctx.reportLayerSurfaceTooLarge(error.width, error.height);
      return false;
    }
    const { surface, layout } = rendered;
    const origin = textSurfaceOrigin(session.anchor, layout, source.align);
    this.#clear(ctx);
    if (session.kind === 'new') {
      const at = ctx.doc.layerIndex(ctx.doc.activeLayerId);
      ctx.execute(
        new AddLayerCommand({
          layer: new Layer({
            name: ctx.textLayerName(source.content),
            width: surface.width,
            height: surface.height,
            x: origin.x,
            y: origin.y,
            surface,
            text: source,
          }),
          index: at + 1,
          prevActiveId: ctx.doc.activeLayerId,
          numberDelta: 0,
          label: ctx.historyLabel('type'),
        }),
      );
      ctx.requestRender();
      return true;
    }
    if (!layer) return false;
    ctx.execute(
      new ReplaceSurfaceCommand({
        layerId: layer.id,
        before: snapshotSurface(layer),
        after: { surface, x: origin.x, y: origin.y, text: source },
        label: ctx.historyLabel('editText'),
      }),
    );
    ctx.requestRender();
    return true;
  }

  cancel(ctx: ToolContext): void {
    if (!this.#session) return;
    this.#clear(ctx);
    ctx.requestRender();
  }

  #beginEdit(layer: Layer, ctx: ToolContext): void {
    const text = layer.text;
    if (!text) return;
    ctx.doc.selectLayer(layer.id);
    ctx.loadTextStyle(text);
    this.#session = {
      kind: 'edit',
      layerId: layer.id,
      before: { ...text, color: { ...text.color } },
      content: text.content,
      anchor: editAnchor(layer, text.align),
    };
    ctx.setLivePaint({ type: 'hideLayer', layerId: layer.id, rect: layerRect(layer) });
    this.#publish(ctx, true);
    ctx.requestRender();
  }

  #publish(ctx: ToolContext, session: boolean): void {
    const current = this.#session;
    ctx.setToolSession(session && !!current);
    ctx.setTextEditor(current ? { content: current.content, anchor: current.anchor } : null);
    ctx.requestOverlay();
  }

  #clear(ctx: ToolContext): void {
    this.#session = null;
    ctx.setLivePaint(null);
    this.#publish(ctx, false);
  }
}

function currentSource(content: string, ctx: ToolContext): TextSource {
  const { fontFamily, fontSize, align } = ctx.options.text;
  return {
    content,
    fontFamily,
    fontSizePx: fontSize,
    align,
    color: { ...ctx.foreground },
  };
}

function hitTextLayer(ctx: ToolContext, point: Point): Layer | undefined {
  for (let i = ctx.doc.layers.length - 1; i >= 0; i--) {
    const layer = ctx.doc.layers[i]!;
    if (!layer.visible || !layer.text) continue;
    const rect = layerRect(layer);
    if (
      point.x >= rect.x &&
      point.x < rect.x + rect.width &&
      point.y >= rect.y &&
      point.y < rect.y + rect.height
    ) {
      return layer;
    }
  }
  return undefined;
}

function editAnchor(layer: Layer, align: TextSource['align']): Point {
  const inner = Math.max(1, layer.surface.width - TEXT_PAD * 2);
  const y = layer.y + TEXT_PAD;
  if (align === 'center') return { x: layer.x + TEXT_PAD + inner / 2, y };
  if (align === 'right') return { x: layer.x + TEXT_PAD + inner, y };
  return { x: layer.x + TEXT_PAD, y };
}
