import type { Document } from '../document/Document';
import { S } from './strings';

export function renameDocument(doc: Document | undefined, value: string) {
  const name = value.trim();
  if (!doc || !name || doc.name === name) return;
  const old = doc.name;
  doc.execute({
    label: S.workbench.rename,
    byteSize: 64 + 2 * (old.length + name.length),
    apply(target) {
      target.name = name;
    },
    revert(target) {
      target.name = old;
    },
  });
}
