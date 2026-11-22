type Fn = (...args: unknown[]) => void;

/**
 * 极小的类型化事件总线。`void` 事件不带 payload。
 */
export class Emitter<Events extends Record<string, unknown>> {
  readonly #handlers = new Map<keyof Events, Set<Fn>>();

  on<K extends keyof Events>(type: K, fn: Listener<Events[K]>): () => void {
    let set = this.#handlers.get(type);
    if (!set) {
      set = new Set();
      this.#handlers.set(type, set);
    }
    set.add(fn as Fn);
    return () => {
      set.delete(fn as Fn);
    };
  }

  emit<K extends keyof Events>(type: K, ...args: Events[K] extends void ? [] : [Events[K]]): void {
    const set = this.#handlers.get(type);
    if (!set) return;
    for (const fn of set) fn(...args);
  }
}

type Listener<P> = P extends void ? () => void : (payload: P) => void;
