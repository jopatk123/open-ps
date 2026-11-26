export type DocumentId = string;
export type LayerId = string;
export type GroupId = string;

let seq = 0;

/** 生成带前缀的唯一 id（测试可预测，生产环境仍足够区分）。 */
export function createId(prefix: string): string {
  seq += 1;
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${seq}-${rand}`;
}
