import type { DoitState, UserPreferences, UserProfile } from '../types';
import { createIdleSession } from '../executionEngine';

export const STORE_VERSION = 3;
export const STORAGE_KEY = 'doit_pwa_state_v3';

export function getDefaultProfile(): UserProfile {
  return { name: '' };
}

export function getDefaultPreferences(): UserPreferences {
  return {
    dayStartTime: '08:00',
    dayEndTime: '22:00',
    defaultSnoozeMinutes: 10,
    soundEnabled: true,
    notificationsEnabled: true,
    theme: 'dark',
    preferredLocale: 'en-IN',
  };
}

export function createEmptyState(): DoitState {
  return {
    version: STORE_VERSION,
    profile: getDefaultProfile(),
    preferences: getDefaultPreferences(),
    goals: [],
    commitments: [],
    evidence: [],
    execution: createIdleSession(),
    updatedAt: Date.now(),
  };
}

export function sanitizeState(raw: unknown): DoitState {
  const empty = createEmptyState();
  if (!raw || typeof raw !== 'object') return empty;

  const c = raw as Partial<DoitState>;
  return {
    version: STORE_VERSION,
    profile: {
      ...getDefaultProfile(),
      ...(c.profile && typeof c.profile === 'object' ? c.profile : {}),
    },
    preferences: {
      ...getDefaultPreferences(),
      ...(c.preferences && typeof c.preferences === 'object' ? c.preferences : {}),
    },
    goals: Array.isArray(c.goals) ? c.goals : [],
    commitments: Array.isArray(c.commitments) ? c.commitments : [],
    evidence: Array.isArray(c.evidence) ? c.evidence : [],
    execution:
      c.execution && typeof c.execution === 'object'
        ? { ...createIdleSession(), ...c.execution }
        : createIdleSession(),
    updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
  };
}

export type StorageChangeListener = (nextState: DoitState) => void;

export interface StorageAdapter {
  readonly kind: 'localStorage' | 'firestore';
  load(): Promise<DoitState>;
  save(state: DoitState): Promise<void>;
  subscribe(listener: StorageChangeListener): () => void;
}
