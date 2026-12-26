import type { Commitment, EvidenceRecord, GoalCategory } from './types';
import { isCompletedStatus, isPendingReviewStatus } from './accountabilityEngine';
import { toLocalDateKey } from './goalPlanner';

export interface DaySummary {
  date: string;
  planned: number;
  completed: number;
  verified: number;
  selfConfirmed: number;
  awaitingVerification: number;
  pending: number;
  rejected: number;
  missed: number;
  completionPct: number;
}

export interface CategoryConsistency {
  category: GoalCategory;
  completed: number;
  total: number;
  rate: number;
}

export interface InsightsData {
  today: DaySummary;
  weeklyPlanned: number;
  weeklyCompleted: number;
  weeklyMissed: number;
  weeklyCompletionPct: number;
  streakDays: number;
  totalFocusMs: number;
  last7Days: Array<{
    date: string;
    label: string;
    planned: number;
    completed: number;
    pct: number;
  }>;
  categories: CategoryConsistency[];
  hasEnoughDataForCharts: boolean;
}

export function computeDaySummary(commitments: Commitment[], dateKey: string): DaySummary {
  const day = commitments.filter((c) => c.date === dateKey);
  const planned = day.length;
  const verified = day.filter((c) => c.status === 'verified').length;
  const selfConfirmed = day.filter((c) => c.status === 'self_confirmed').length;
  const completed = verified + selfConfirmed;
  const awaitingVerification = day.filter((c) => isPendingReviewStatus(c.status)).length;
  const rejected = day.filter((c) => c.status === 'rejected').length;
  const missed = day.filter((c) => c.status === 'missed').length;
  const pending = day.filter(
    (c) => c.status === 'pending' || c.status === 'in_progress' || isPendingReviewStatus(c.status)
  ).length;

  return {
    date: dateKey,
    planned,
    completed,
    verified,
    selfConfirmed,
    awaitingVerification,
    pending,
    rejected,
    missed,
    completionPct: planned > 0 ? Math.round((completed / planned) * 100) : 0,
  };
}

export function computeStreakDays(commitments: Commitment[], now: Date = new Date()): number {
  const completedDates = new Set<string>();
  for (const c of commitments) {
    if (isCompletedStatus(c.status)) completedDates.add(c.date);
  }
  if (completedDates.size === 0) return 0;

  let streak = 0;
  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);

  if (!completedDates.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (completedDates.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

export function computeInsights(
  commitments: Commitment[],
  evidence: EvidenceRecord[],
  activeTimerElapsedMs = 0,
  now: Date = new Date()
): InsightsData {
  const todayKey = toLocalDateKey(now);
  const today = computeDaySummary(commitments, todayKey);

  const last7Days: InsightsData['last7Days'] = [];
  const last7Keys = new Set<string>();

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = toLocalDateKey(d);
    last7Keys.add(key);
    const s = computeDaySummary(commitments, key);
    last7Days.push({
      date: key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      planned: s.planned,
      completed: s.completed,
      pct: s.completionPct,
    });
  }

  const weekItems = commitments.filter((c) => last7Keys.has(c.date));
  const weeklyPlanned = weekItems.length;
  const weeklyCompleted = weekItems.filter((c) => isCompletedStatus(c.status)).length;
  const weeklyMissed = weekItems.filter((c) => c.status === 'missed').length;
  const weeklyCompletionPct =
    weeklyPlanned > 0 ? Math.round((weeklyCompleted / weeklyPlanned) * 100) : 0;

  const streakDays = computeStreakDays(commitments, now);
  const recordedFocusMs = evidence
    .filter((e) => e.type === 'focus_timer' && e.mediaMeta?.durationMs)
    .reduce((sum, e) => sum + (e.mediaMeta?.durationMs ?? 0), 0);
  const totalFocusMs = recordedFocusMs + Math.max(0, activeTimerElapsedMs);

  const catMap = new Map<GoalCategory, { completed: number; total: number }>();
  for (const c of commitments) {
    if (c.status === 'pending' && c.scheduledAtMs > now.getTime()) continue;
    const prev = catMap.get(c.category) ?? { completed: 0, total: 0 };
    prev.total += 1;
    if (isCompletedStatus(c.status)) prev.completed += 1;
    catMap.set(c.category, prev);
  }

  const categories: CategoryConsistency[] = Array.from(catMap.entries())
    .map(([category, st]) => ({
      category,
      completed: st.completed,
      total: st.total,
      rate: st.total > 0 ? Math.round((st.completed / st.total) * 100) : 0,
    }))
    .sort((a, b) => b.rate - a.rate || b.total - a.total);

  const resolvedCount = commitments.filter(
    (c) => isCompletedStatus(c.status) || c.status === 'missed' || c.status === 'rejected'
  ).length;

  return {
    today,
    weeklyPlanned,
    weeklyCompleted,
    weeklyMissed,
    weeklyCompletionPct,
    streakDays,
    totalFocusMs,
    last7Days,
    categories,
    hasEnoughDataForCharts: resolvedCount >= 2,
  };
}
