import { defaultVerificationPrompt, toLocalDateKey } from './goalPlanner';
import type {
  DraftGoalInput,
  GoalCategory,
  GoalPriority,
  RecurrenceType,
  VerificationMethod,
} from './types';

export interface AiScheduleItem {
  title: string;
  start_time: string;
  end_time: string;
  note: string;
}

export interface AiPlanUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ValidatedAiPlan {
  drafts: DraftGoalInput[];
  schedule: AiScheduleItem[];
  conflicts: string[];
  clarifications: string[];
  summary: string;
  meta: {
    model: string;
    latencyMs: number;
    usage: AiPlanUsage | null;
    remainingToday: number | null;
  };
}

const VALID_CATEGORIES: GoalCategory[] = [
  'study',
  'health',
  'fitness',
  'work',
  'reading',
  'personal',
  'other',
];

const CATEGORY_ALIASES: Record<string, GoalCategory> = {
  learning: 'study',
  education: 'study',
  coding: 'study',
  wellness: 'health',
  hydration: 'health',
  exercise: 'fitness',
  workout: 'fitness',
  productivity: 'work',
  career: 'work',
  books: 'reading',
  habit: 'personal',
  habits: 'personal',
};

const VALID_VERIFICATION: VerificationMethod[] = ['self', 'timer', 'camera', 'upload', 'ai_future'];
const VERIFICATION_ALIASES: Record<string, VerificationMethod> = {
  self_confirmation: 'self',
  self_confirm: 'self',
  focus_timer: 'timer',
  camera_evidence: 'camera',
  photo_upload: 'upload',
  ai_verification: 'ai_future',
};

const VALID_RECURRENCE: RecurrenceType[] = ['once', 'daily', 'weekly', 'custom', 'interval'];
const VALID_PRIORITY: GoalPriority[] = ['low', 'medium', 'high'];

function makeSafeLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ai_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `ai_${Math.random().toString(36).slice(2, 10)}`;
}

function isHHMM(v: unknown): v is string {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

function isISODate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function normalizeCategory(v: unknown): GoalCategory {
  if (typeof v !== 'string') return 'other';
  const k = v.trim().toLowerCase();
  if (VALID_CATEGORIES.includes(k as GoalCategory)) return k as GoalCategory;
  return CATEGORY_ALIASES[k] ?? 'other';
}

function normalizeVerification(v: unknown): VerificationMethod {
  if (typeof v !== 'string') return 'self';
  const k = v.trim().toLowerCase();
  if (VALID_VERIFICATION.includes(k as VerificationMethod)) return k as VerificationMethod;
  return VERIFICATION_ALIASES[k] ?? 'self';
}

/**
 * Strictly validates and maps a Sarvam AI JSON plan onto DOIT's DraftGoalInput[] model.
 * Security rule: ALWAYS ignores AI-provided IDs, timestamps, evidence, and completion statuses.
 */
export function validateAiPlanPayload(
  raw: unknown,
  defaultWindowStart = '08:00',
  defaultWindowEnd = '22:00'
): ValidatedAiPlan {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI planner returned an invalid payload.');
  }
  const obj = raw as Record<string, unknown>;
  const rawGoals = Array.isArray(obj.goals) ? obj.goals : [];

  const drafts: DraftGoalInput[] = [];
  for (const item of rawGoals.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const g = item as Record<string, unknown>;
    const title = typeof g.title === 'string' ? g.title.trim().slice(0, 120) : '';
    if (!title) continue;

    const category = normalizeCategory(g.category);
    const verificationMethod = normalizeVerification(g.verification_method);

    const durRaw = Number(g.duration_minutes);
    const durationMinutes = Number.isFinite(durRaw)
      ? Math.max(1, Math.min(480, Math.round(durRaw)))
      : 30;

    const intervalRaw =
      g.reminder_interval_minutes === null || g.reminder_interval_minutes === undefined
        ? null
        : Number(g.reminder_interval_minutes);
    const reminderIntervalMinutes =
      intervalRaw !== null && Number.isFinite(intervalRaw) && intervalRaw >= 10
        ? Math.min(360, Math.round(intervalRaw))
        : null;

    const recRaw = typeof g.recurrence === 'string' ? g.recurrence.toLowerCase() : 'once';
    const recurrence: RecurrenceType = VALID_RECURRENCE.includes(recRaw as RecurrenceType)
      ? (recRaw as RecurrenceType)
      : reminderIntervalMinutes
        ? 'interval'
        : 'once';

    const priRaw = typeof g.priority === 'string' ? g.priority.toLowerCase() : 'medium';
    const priority: GoalPriority = VALID_PRIORITY.includes(priRaw as GoalPriority)
      ? (priRaw as GoalPriority)
      : 'medium';

    // Always assign a fresh safe local ID (never trust AI IDs)
    drafts.push({
      id: makeSafeLocalId(),
      title,
      description: '',
      category,
      startTime: isHHMM(g.start_time)
        ? g.start_time
        : recurrence === 'interval'
          ? defaultWindowStart
          : null,
      endTime:
        recurrence === 'interval'
          ? isHHMM(g.end_time)
            ? g.end_time
            : defaultWindowEnd
          : null,
      deadline: isISODate(g.deadline) ? g.deadline : toLocalDateKey(),
      durationMinutes,
      recurrence,
      recurrenceDays:
        recurrence === 'daily' || recurrence === 'interval'
          ? [0, 1, 2, 3, 4, 5, 6]
          : recurrence === 'weekly'
            ? [new Date().getDay()]
            : [],
      reminderIntervalMinutes,
      reminderEnabled: true,
      priority,
      verificationMethod,
      verificationPrompt: defaultVerificationPrompt(verificationMethod, category, title),
      clarification: null,
    });
  }

  if (drafts.length === 0) {
    throw new Error('AI planner returned no valid goals.');
  }

  const schedule: AiScheduleItem[] = (Array.isArray(obj.schedule) ? obj.schedule : [])
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .slice(0, 24)
    .map((s) => ({
      title: typeof s.title === 'string' ? s.title.trim().slice(0, 120) : '',
      start_time: isHHMM(s.start_time) ? s.start_time : '',
      end_time: isHHMM(s.end_time) ? s.end_time : '',
      note: typeof s.note === 'string' ? s.note.trim().slice(0, 160) : '',
    }))
    .filter((s) => s.title && s.start_time && s.end_time);

  const conflicts = (Array.isArray(obj.conflicts) ? obj.conflicts : [])
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .slice(0, 10)
    .map((x) => x.trim().slice(0, 200));

  const clarifications = (Array.isArray(obj.clarifications) ? obj.clarifications : [])
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .slice(0, 6)
    .map((x) => x.trim().slice(0, 200));

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 240)
      : `Suggested ${drafts.length} goal${drafts.length === 1 ? '' : 's'} for today.`;

  const metaObj = obj.meta && typeof obj.meta === 'object' ? (obj.meta as Record<string, unknown>) : {};

  return {
    drafts,
    schedule,
    conflicts,
    clarifications,
    summary,
    meta: {
      model: typeof metaObj.model === 'string' ? metaObj.model : 'sarvam-105b',
      latencyMs: typeof metaObj.latencyMs === 'number' ? metaObj.latencyMs : 0,
      usage:
        metaObj.usage && typeof metaObj.usage === 'object'
          ? (metaObj.usage as AiPlanUsage)
          : null,
      remainingToday:
        typeof metaObj.remainingToday === 'number' ? metaObj.remainingToday : null,
    },
  };
}
