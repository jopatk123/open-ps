import { penCursors } from '../cursors';
import type { Point } from '../../lib/geometry';
import type { SelectionMode } from '../../document/Selection';
import { workPathCommand } from '../../document/history/commands/workPathCommand';
import { mapAnchor, type WorkPath } from '../../document/workPath';
import { combineSelection, optionMode } from '../selectionMode';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { pathSelection } from './pathSelection';
import { insertAnchor } from './bezier';
import { hitTest } from './hitTest';
import { constrain, setHandle, straightAnchor } from './path';
import { drawPath } from './pathOverlay';

interface Drag {
  kind: 'move' | 'create' | 'inHandle' | 'outHandle';
  start: Point;
  base: WorkPath;
  label: string;
}

export class PenTool implements Tool {
  readonly id = 'pen' as const;
  #path: WorkPath | null = null;
  #drag: Drag | null = null;
  #selected = -1;
  #hidden = new WeakSet<WorkPath>();

  busy() {
    return !!this.#drag;
  }
  hasPath() {
    return !!this.#path;
  }
  canCommit() {
    return (this.#path?.anchors.length ?? 0) >= 3 && !this.busy();
  }

  #hover(ctx: ToolContext) {
    return this.#path && ctx.hover && !this.#drag
      ? hitTest(this.#path, ctx.hover, ctx.viewport.zoom, this.#selected)
      : null;
  }

  action(ctx: ToolContext): keyof typeof penCursors {
    if (this.#drag) {
      if (this.#drag.kind === 'move') return 'anchor';
      return this.#drag.kind === 'create' ? 'draw' : 'handle';
    }
    const hit = this.#hover(ctx);
    if (!hit) return this.#path?.closed ? 'closed' : this.hasPath() ? 'draw' : 'start';
    if (hit.kind === 'segment') return 'insert';
    if (hit.kind === 'close' && !ctx.altDown && !ctx.primaryDown) return 'close';
    if (hit.kind === 'inHandle' || hit.kind === 'outHandle') return 'handle';
    return ctx.altDown ? 'convert' : 'anchor';
  }

  cursor(ctx: ToolContext) {
    return penCursors[this.action(ctx)];
  }

  activate(ctx: ToolContext) {
    this.sync(ctx);
  }
  deactivate(ctx: ToolContext) {
    this.#drag = null;
    this.#selected = -1;
    this.#path = null;
    this.#refresh(ctx);
  }
  sync(ctx: ToolContext) {
    const path = ctx.doc.workPath;
    const visible = path && !this.#hidden.has(path) ? path : null;
    if (this.#path !== visible) {
      this.#drag = null;
      this.#selected = -1;
      this.#path = visible;
    }
    this.#refresh(ctx);
  }
  #refresh(ctx: ToolContext) {
    ctx.setToolSession(this.hasPath());
    ctx.requestOverlay();
  }
  #save(ctx: ToolContext, path: WorkPath | null, label: string) {
    this.#path = path;
    if (ctx.doc.workPath !== path) ctx.execute(workPathCommand(ctx.doc.workPath, path, label));
    this.#refresh(ctx);
  }
  resume(ctx: ToolContext) {
    if (ctx.doc.workPath) this.#hidden.delete(ctx.doc.workPath);
    this.sync(ctx);
  }
  clear(ctx: ToolContext) {
    this.#drag = null;
    this.#selected = -1;
    this.#save(ctx, null, '删除工作路径');
  }
  cancelSession(ctx: ToolContext) {
    if (this.#drag) this.pointerCancel(ctx);
    else this.clear(ctx);
  }
  commitSession(ctx: ToolContext) {
    this.commit(ctx, optionMode(ctx.options.pen.mode));
  }
  selection(ctx: ToolContext) {
    return this.canCommit() && this.#path ? pathSelection(this.#path, ctx) : null;
  }
  hide(ctx: ToolContext) {
    if (this.#path) this.#hidden.add(this.#path);
    this.deactivate(ctx);
  }
  commit(ctx: ToolContext, mode: SelectionMode) {
    const next = this.selection(ctx);
    if (!next) return false;
    this.hide(ctx);
    ctx.commitSelection(combineSelection(ctx.doc.selection, next, mode), mode);
    return true;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext) {
    this.sync(ctx);
    const path = this.#path ?? { anchors: [], closed: false };
    const hit = hitTest(path, e.doc, ctx.viewport.zoom, this.#selected);
    if (hit?.kind === 'close' && !e.alt && !e.ctrl) {
      this.#selected = 0;
      this.#save(ctx, { ...path, closed: true }, '闭合路径');
      return;
    }
    let base = path,
      kind: Drag['kind'] = 'move',
      label = '移动锚点';
    if (!hit) {
      if (path.closed) {
        this.#selected = -1;
        ctx.requestOverlay();
        return;
      }
      this.#selected = path.anchors.length;
      const last = path.anchors.at(-1);
      const p = e.shift && last ? constrain(last.point, e.doc) : e.doc;
      base = { closed: false, anchors: [...path.anchors, straightAnchor(p)] };
      kind = 'create';
      label = '添加锚点';
    } else if (hit.kind === 'segment') {
      this.#selected = hit.index + 1;
      base = insertAnchor(path, hit.index, hit.t);
      label = '插入锚点';
    } else {
      this.#selected = hit.index;
      if (hit.kind === 'inHandle' || hit.kind === 'outHandle') {
        kind = hit.kind;
        label = '调整方向柄';
      } else if (e.alt) {
        const anchors = path.anchors.slice();
        anchors[hit.index] = straightAnchor(anchors[hit.index]!.point);
        base = { ...path, anchors };
        kind = 'create';
        label = '转换锚点';
      }
    }
    this.#drag = { kind, start: e.doc, base, label };
    this.#path = base;
    this.#refresh(ctx);
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext) {
    const drag = this.#drag;
    if (!drag) return;
    const { kind, base, start } = drag;
    const anchors = base.anchors.slice(),
      a = anchors[this.#selected]!;
    if (Math.hypot(e.doc.x - start.x, e.doc.y - start.y) * ctx.viewport.zoom < 2) {
      this.#path = base;
    } else {
      if (kind === 'move') {
        const p = e.shift ? constrain(start, e.doc) : e.doc;
        anchors[this.#selected] = mapAnchor(a, (q) => ({
          x: q.x + p.x - start.x,
          y: q.y + p.y - start.y,
        }));
      } else {
        const p = e.shift ? constrain(a.point, e.doc) : e.doc;
        anchors[this.#selected] = setHandle(
          a,
          kind === 'create' ? 'outHandle' : kind,
          p,
          kind !== 'create' && e.alt,
          kind === 'create',
        );
      }
      this.#path = { ...base, anchors };
    }
    ctx.requestOverlay();
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext) {
    if (!this.#drag) return;
    this.pointerMove(e, ctx);
    const { label } = this.#drag;
    this.#drag = null;
    this.#save(ctx, this.#path, label);
  }
  pointerCancel(ctx: ToolContext) {
    this.#drag = null;
    this.sync(ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext) {
    const path = this.#path;
    if (!path) return false;
    if (e.code === 'Escape') {
      this.cancelSession(ctx);
      return true;
    }
    if (this.#drag) return ['Enter', 'NumpadEnter', 'Backspace', 'Delete'].includes(e.code);
    if (e.code === 'Enter' || e.code === 'NumpadEnter')
      return this.commit(
        ctx,
        e.shiftKey || e.altKey
          ? modeFromMods(e.shiftKey, e.altKey)
          : optionMode(ctx.options.pen.mode),
      );
    const anchors = path.anchors.slice();
    if (e.code === 'Backspace' || e.code === 'Delete') {
      if (e.code === 'Backspace' && path.closed) {
        this.#save(ctx, { ...path, closed: false }, '重新打开路径');
        return true;
      }
      if (e.code === 'Delete' && this.#selected < 0) return true;
      anchors.splice(e.code === 'Delete' ? this.#selected : anchors.length - 1, 1);
      this.#selected = anchors.length - 1;
      this.#save(
        ctx,
        anchors.length ? { anchors, closed: path.closed && anchors.length >= 3 } : null,
        '删除锚点',
      );
      return true;
    }
    const a = anchors[this.#selected];
    if (a && e.code.startsWith('Arrow')) {
      const step = e.shiftKey ? 10 : 1;
      const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
      const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
      anchors[this.#selected] = mapAnchor(a, (p) => ({ x: p.x + dx, y: p.y + dy }));
      this.#save(ctx, { ...path, anchors }, '微移锚点');
      return true;
    }
    return false;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext) {
    if (this.#path)
      drawPath(
        g,
        ctx,
        this.#path,
        this.#selected,
        this.#hover(ctx),
        ctx.options.pen.preview && !this.#drag,
      );
  }
}

export function modeFromMods(shift: boolean, alt: boolean): SelectionMode {
  if (shift && alt) return 'intersect';
  if (shift) return 'add';
  if (alt) return 'subtract';
  return 'replace';
}
