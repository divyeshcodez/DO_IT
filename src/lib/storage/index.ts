import { createLocalStorageAdapter } from './localStorageAdapter';
import type { StorageAdapter } from './types';

export * from './types';
export { getFirebaseStatus } from './firebaseAdapter';

let cached: StorageAdapter | null = null;

export function getStorageAdapter(): StorageAdapter {
  if (!cached) cached = createLocalStorageAdapter();
  return cached;
}
