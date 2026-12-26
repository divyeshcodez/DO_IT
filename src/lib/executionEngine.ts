import type { ExecutionSession } from './types';

export function createIdleSession(): ExecutionSession {
  return {
    status: 'idle',
    commitmentId: null,
    goalId: null,
    startedAt: null,
    accumulatedMs: 0,
    targetDurationMs: 0,
  };
}

/**
 * Wall-clock elapsed time calculation.
 * Never depends on setInterval tick counts so inactive browser tabs
 * and full page refreshes always stay accurate.
 */
export function getElapsedMs(session: ExecutionSession, now: number = Date.now()): number {
  if (session.status === 'running' && session.startedAt !== null) {
    return Math.max(0, session.accumulatedMs + (now - session.startedAt));
  }
  return Math.max(0, session.accumulatedMs);
}

export function getRemainingMs(session: ExecutionSession, now: number = Date.now()): number {
  return Math.max(0, session.targetDurationMs - getElapsedMs(session, now));
}

export function getOvertimeMs(session: ExecutionSession, now: number = Date.now()): number {
  const diff = getElapsedMs(session, now) - session.targetDurationMs;
  return diff > 0 ? diff : 0;
}

export function getTimerFraction(session: ExecutionSession, now: number = Date.now()): number {
  if (session.targetDurationMs <= 0) return 0;
  return Math.min(1, getElapsedMs(session, now) / session.targetDurationMs);
}

export function prepareSessionForCommitment(
  commitmentId: string,
  goalId: string,
  durationMinutes: number,
  initialAccumulatedMs = 0
): ExecutionSession {
  return {
    status: initialAccumulatedMs > 0 ? 'paused' : 'ready',
    commitmentId,
    goalId,
    startedAt: null,
    accumulatedMs: Math.max(0, initialAccumulatedMs),
    targetDurationMs: Math.max(1, durationMinutes) * 60 * 1000,
  };
}

export function startTimer(session: ExecutionSession, now: number = Date.now()): ExecutionSession {
  if (!session.commitmentId) return session;
  if (session.status === 'running') return session;
  return {
    ...session,
    status: 'running',
    startedAt: now,
  };
}

export function pauseTimer(session: ExecutionSession, now: number = Date.now()): ExecutionSession {
  if (session.status !== 'running') return session;
  return {
    ...session,
    status: 'paused',
    accumulatedMs: getElapsedMs(session, now),
    startedAt: null,
  };
}

export function resumeTimer(session: ExecutionSession, now: number = Date.now()): ExecutionSession {
  if (session.status !== 'paused' && session.status !== 'ready') return session;
  if (!session.commitmentId) return session;
  return {
    ...session,
    status: 'running',
    startedAt: now,
  };
}

export function resetTimer(session: ExecutionSession): ExecutionSession {
  if (!session.commitmentId) return session;
  return {
    ...session,
    status: 'ready',
    startedAt: null,
    accumulatedMs: 0,
  };
}

export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatMinutesLabel(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatDurationMs(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 1) {
    const secs = Math.max(0, Math.round(ms / 1000));
    return `${secs}s`;
  }
  return formatMinutesLabel(totalMinutes);
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
