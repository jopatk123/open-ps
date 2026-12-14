import { expandGroup } from '../../document/groupSession';
import {
  ReplaceSurfaceCommand,
  snapshotSurface,
} from '../../document/history/commands/ReplaceSurfaceCommand';
import { cloneTextSource, Layer, type TextSource } from '../../document/Layer';
import { LayerSurfaceSizeError } from '../../document/ops/canvasGeometry';
import { deleteLayersCommand } from '../../document/ops/deleteLayers';
import { layerRect } from '../../document/ops/floatPixels';
import { insertLayerAboveCommand } from '../../document/ops/insertLayer';
import { groupOfLayer, isEffectivelyVisible } from '../../document/ops/layerGroups';
import { remappedMask } from '../../document/ops/layerMask';
import {
  measureTextLayout,
  renderText,
  textEditAnchor,
  textSourcesEqual,
  textSurfaceOrigin,
} from '../../document/ops/renderText';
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

  get editingLayerId(): LayerId | undefined {
    return this.#session?.kind === 'edit' ? this.#session.layerId : undefined;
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
    const hit = e.shift ? undefined : hitTextLayer(ctx, e.doc);
    if (hit) {
      const group = groupOfLayer(ctx.doc.groups, hit.id);
      if (group) expandGroup(ctx.doc, group.id);
      ctx.selectLayer(hit.id);
      if (!hit.locked) this.beginEdit(hit, ctx);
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
      source.color.a = before.color.a;
      if (!layer || layer.locked || textSourcesEqual(source, before)) {
        this.cancel(ctx);
        return false;
      }
      if (!source.content.trim()) {
        const cmd = deleteLayersCommand(ctx.doc, [layer.id], ctx.historyLabel('editText'));
        // 文档必须至少保留一层。唯一图层清空时保留原文。
        if (!cmd) {
          this.cancel(ctx);
          return false;
        }
        this.#clear(ctx);
        ctx.execute(cmd);
        ctx.requestRender();
        return true;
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
      ctx.execute(
        insertLayerAboveCommand(ctx.doc, {
          layer: new Layer({
            name: ctx.textLayerName(source.content),
            width: surface.width,
            height: surface.height,
            x: origin.x,
            y: origin.y,
            surface,
            text: source,
          }),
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
        before: { ...snapshotSurface(layer), name: layer.name },
        after: {
          name:
            layer.name === ctx.textLayerName(session.before.content)
              ? ctx.textLayerName(source.content)
              : layer.name,
          surface,
          ...origin,
          text: source,
          mask: remappedMask(layer, { ...origin, width: surface.width, height: surface.height }),
        },
        label: ctx.historyLabel('editText'),
      }),
    );
    ctx.requestRender();
    return true;
  }

  cancel(ctx: ToolContext): void {
    if (!this.#session) return;
    if (this.#session.kind === 'edit') {
      const source = ctx.doc.layerById(this.#session.layerId)?.text;
      if (source) ctx.loadTextStyle(source);
    }
    this.#clear(ctx);
    ctx.requestRender();
  }

  beginEdit(layer: Layer, ctx: ToolContext): void {
    if (this.#session || layer.locked || !isEffectivelyVisible(layer, ctx.doc.groups)) return;
    const text = layer.text;
    if (!text) return;
    ctx.loadTextStyle(text);
    this.#session = {
      kind: 'edit',
      layerId: layer.id,
      before: cloneTextSource(text),
      content: text.content,
      anchor: textEditAnchor(layer),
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
  const t = ctx.options.text;
  return {
    content,
    fontFamily: t.fontFamily,
    fontSizePx: t.fontSize,
    align: t.align,
    color: { ...ctx.foreground },
    leadingPx: t.leadingPx,
    tracking: t.tracking,
    scaleX: t.scaleX,
    scaleY: t.scaleY,
    fauxBold: t.fauxBold,
    fauxItalic: t.fauxItalic,
    allCaps: t.allCaps,
    underline: t.underline,
    strikethrough: t.strikethrough,
  };
}

function hitTextLayer(ctx: ToolContext, point: Point): Layer | undefined {
  for (let i = ctx.doc.layers.length - 1; i >= 0; i--) {
    const layer = ctx.doc.layers[i]!;
    if (!layer.text || !isEffectivelyVisible(layer, ctx.doc.groups)) continue;
    const rect = layerRect(layer);
    if (
      point.x >= rect.x &&
      point.x < rect.x + rect.width &&
      point.y >= rect.y &&
      point.y < rect.y + rect.height
    ) {
      // 跳过短行旁的空白和效果留边，避免遮住下层文字。
      try {
        const layout = measureTextLayout(layer.text);
        const x = point.x - rect.x,
          y = point.y - rect.y;
        const height = (layer.text.fontSizePx * (layer.text.scaleY ?? 100)) / 100;
        if (
          layout.lines.some(
            (line) =>
              line.text.trim() &&
              x >= line.x - 3 &&
              x <= line.x + line.width + 3 &&
              y >= line.y - 3 &&
              y <= line.y + height + 3,
          )
        )
          return layer;
      } catch (error) {
        // 换设备后替代字体可能导致排版超限，仍允许打开修改。
        if (!(error instanceof LayerSurfaceSizeError)) throw error;
        return layer;
      }
    }
  }
  return undefined;
}
