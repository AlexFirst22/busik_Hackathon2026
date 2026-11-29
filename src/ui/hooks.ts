import { useSyncExternalStore } from 'react';
import type { Storage } from '@src/store/storage';

export function useStorage<D>(storage: Storage<D>, fallback: D): D {
  return useSyncExternalStore(storage.subscribe, () => storage.getSnapshot() ?? fallback);
}
