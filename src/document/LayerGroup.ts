import { createId, type GroupId, type LayerId } from '../lib/id';

export class LayerGroup {
  readonly id: GroupId;
  name: string;
  visible: boolean;
  memberIds: LayerId[];

  constructor(init: {
    id?: GroupId;
    name: string;
    visible?: boolean;
    memberIds: readonly LayerId[];
  }) {
    this.id = init.id ?? createId('group');
    this.name = init.name;
    this.visible = init.visible !== false;
    this.memberIds = [...init.memberIds];
  }

  clone(): LayerGroup {
    return new LayerGroup({
      id: this.id,
      name: this.name,
      visible: this.visible,
      memberIds: this.memberIds,
    });
  }
}

export function snapshotGroups(groups: readonly LayerGroup[]): LayerGroup[] {
  return groups.map((group) => group.clone());
}
