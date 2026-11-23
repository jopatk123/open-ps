import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runGeometryEdit } from '../../src/app/documentLifecycle';
import { useUiStore } from '../../src/app/stores/ui';
import type { Document } from '../../src/document/Document';
import type { Command } from '../../src/document/history/Command';
import { LayerSurfaceSizeError } from '../../src/document/ops/canvasGeometry';

describe('documentLifecycle.runGeometryEdit', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('执行工厂返回的命令', () => {
    const execute = vi.fn();
    const command = { label: '画布大小' } as Command;
    expect(runGeometryEdit({ execute } as unknown as Document, () => command)).toBe(true);
    expect(execute).toHaveBeenCalledWith(command);
  });

  it('工厂返回空时不调用 execute', () => {
    const execute = vi.fn();
    expect(runGeometryEdit({ execute } as unknown as Document, () => null)).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('图层尺寸超限时 toast 并返回 false', () => {
    expect(
      runGeometryEdit({ execute: vi.fn() } as unknown as Document, () => {
        throw new LayerSurfaceSizeError(9, 8);
      }),
    ).toBe(false);
    expect(useUiStore().toast?.message).toContain('9 × 8');
  });
});
