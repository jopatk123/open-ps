import type { Point } from '../../../lib/geometry';
import { mapAnchor, type WorkPath } from '../../workPath';
import type { Command } from '../Command';

export function workPathCommand(
  before: WorkPath | null,
  after: WorkPath | null,
  label: string,
): Command {
  return {
    label,
    affects: 'path',
    byteSize: 96 + 128 * ((before?.anchors.length ?? 0) + (after?.anchors.length ?? 0)),
    apply(doc) {
      doc.workPath = after;
    },
    revert(doc) {
      doc.workPath = before;
    },
  };
}

export function transformPath(path: WorkPath, map: (p: Point) => Point): Command {
  return workPathCommand(
    path,
    { ...path, anchors: path.anchors.map((a) => mapAnchor(a, map)) },
    '变换工作路径',
  );
}
