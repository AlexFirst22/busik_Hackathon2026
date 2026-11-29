export class TabLocks {
  #tails = new Map<number, Promise<void>>();

  async run<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(tabId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>(resolve => (release = resolve));
    const tail = previous.then(() => current);
    this.#tails.set(tabId, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.#tails.get(tabId) === tail) this.#tails.delete(tabId);
    }
  }

  isBusy(tabId: number): boolean {
    return this.#tails.has(tabId);
  }
}
