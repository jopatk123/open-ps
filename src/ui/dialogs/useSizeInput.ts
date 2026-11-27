import { ref } from 'vue';

/** 编辑时保留输入原文，失焦后再显示换算结果。 */
export function useSizeInput(
  format: () => number | string,
  update: (value: number | null) => void,
) {
  const draft = ref<string | null>(null);
  return {
    get text() {
      return draft.value ?? format();
    },
    input(event: Event) {
      const field = event.target as HTMLInputElement;
      draft.value = field.value;
      update(Number.isFinite(field.valueAsNumber) ? field.valueAsNumber : null);
    },
    reset() {
      draft.value = null;
    },
  };
}
