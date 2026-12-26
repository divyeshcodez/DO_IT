import {
  STORAGE_KEY,
  createEmptyState,
  sanitizeState,
  type StorageAdapter,
  type StorageChangeListener,
} from './types';
import type { DoitState } from '../types';

export function createLocalStorageAdapter(): StorageAdapter {
  return {
    kind: 'localStorage',

    async load(): Promise<DoitState> {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return createEmptyState();
        return sanitizeState(JSON.parse(raw));
      } catch {
        return createEmptyState();
      }
    },

    async save(state: DoitState): Promise<void> {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        throw new Error(
          'Local storage quota reached. Delete old evidence images or sign in to sync with cloud storage.'
        );
      }
    },

    subscribe(listener: StorageChangeListener): () => void {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try {
          listener(sanitizeState(JSON.parse(event.newValue)));
        } catch {
          // ignore malformed writes
        }
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
  };
}
