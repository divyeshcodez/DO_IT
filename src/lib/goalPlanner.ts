import type {
  Commitment,
  DraftGoalInput,
  Goal,
  GoalCategory,
  GoalPriority,
  RecurrenceType,
  VerificationMethod,
} from './types';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function dateTimeToEpochMs(dateKey: string, hhmm: string): number {
  const [y, mo, d] = dateKey.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, (mo || 1) - 1, d || 1, h || 0, mi || 0, 0, 0).getTime();
}

export function defaultVerificationPrompt(
  method: VerificationMethod,
  category: GoalCategory,
  title: string
): string {
  switch (method) {
    case 'timer':
      return `Focus timer evidence: run the DOIT timer for "${title}" until at least 90% of your committed duration elapses. Only wall-clock elapsed time is recorded.`;
    case 'camera':
      return category === 'fitness'
        ? 'Camera evidence (explicit consent): capture a single still photo of your workout setup or finished session. Camera never records continuously and shuts off immediately after capture.'
        : 'Camera evidence (explicit consent): capture a single still photo of your completed work or notes. Photos move to Awaiting verification — DOIT never claims AI verified unobservable actions.';
    case 'upload':
      return 'Photo upload evidence: compressed and analyzed temporarily via serverless vision API, then discarded immediately. Zero permanent image storage — only the verification feedback is saved in Firestore.';
    case 'ai_future':
      return 'Future AI verification placeholder: Sarvam AI / vision verification is not connected yet. Proofs are queued for manual review.';
    case 'self':
    default:
      return 'Self-confirmation: confirm honestly that you followed through. Stored distinctly as self_confirmed.';
  }
}

function detectCategory(text: string): GoalCategory {
  const lower = text.toLowerCase();
  if (/\b(water|hydrate|drink|meditat|vitamin|pill|medicine|sleep|nap|stretch|posture|breathe|eyes|break)\b/.test(lower)) {
    return 'health';
  }
  if (/\b(exercise|workout|gym|run|jog|walk|yoga|pushup|cardio|lift|cycling|swim|sport)\b/.test(lower)) {
    return 'fitness';
  }
  if (/\b(study|dsa|java|python|exam|chapter|lecture|revision|revise|homework|assignment|college|math|physics|code|learn|course|quiz)\b/.test(lower)) {
    return 'study';
  }
  if (/\b(read|reading|book|pages|article|paper)\b/.test(lower)) {
    return 'reading';
  }
  if (/\b(work|meeting|project|report|email|client|deploy|bug|feature|pr|slides|presentation|office|ship)\b/.test(lower)) {
    return 'work';
  }
  if (/\b(clean|laundry|grocery|journal|budget|call|errand|room|organize)\b/.test(lower)) {
    return 'personal';
  }
  return 'other';
}

function suggestVerification(category: GoalCategory, text: string): VerificationMethod {
  const lower = text.toLowerCase();
  if (/\b(photo|picture|selfie|proof|snap|camera)\b/.test(lower)) return 'camera';
  if (/\b(upload|screenshot|submit|assignment|pdf)\b/.test(lower)) return 'upload';
  if (/\b(water|drink|stretch|vitamin|break|walk|journal)\b/.test(lower)) return 'self';
  if (category === 'study' || category === 'work' || category === 'reading') return 'timer';
  if (category === 'fitness') return 'camera';
  return 'self';
}

function parseSingleClock(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = m[2] ? Number(m[2]) : 0;
  const ap = m[3].toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

function extractTimeWindow(text: string): { start: string | null; end: string | null } {
  const between = text.match(/\bbetween\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s+(?:and|to|-)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
  if (between) {
    return { start: parseSingleClock(between[1]), end: parseSingleClock(between[2]) };
  }
  const fromTo = text.match(/\bfrom\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s+(?:to|until|-)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
  if (fromTo) {
    return { start: parseSingleClock(fromTo[1]), end: parseSingleClock(fromTo[2]) };
  }
  const atMatch = text.match(/\b(?:at|by|around)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
  if (atMatch) return { start: parseSingleClock(atMatch[1]), end: null };

  if (/\bbefore\s+sleep|before\s+bed|tonight\b/i.test(text)) {
    return { start: '21:30', end: null };
  }
  if (/\bin\s+the\s+morning\b/i.test(text)) {
    return { start: '08:00', end: null };
  }
  return { start: null, end: null };
}

function extractDurationMinutes(text: string): number | null {
  const cleaned = text.replace(/\bevery\s+\d+\s*(?:min|mins|minutes|hr|hrs|hours?)\b/gi, '');
  const hrMin = cleaned.match(/\b(\d+)\s*(?:h|hr|hrs|hours?)\s*(?:and\s*)?(\d+)\s*(?:m|min|mins|minutes?)\b/i);
  if (hrMin) return Number(hrMin[1]) * 60 + Number(hrMin[2]);
  const hr = cleaned.match(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)\b/i);
  if (hr) return Math.round(Number(hr[1]) * 60);
  const min = cleaned.match(/\b(\d+)\s*(?:m|min|mins|minutes?)\b/i);
  if (min) return Number(min[1]);
  const pages = cleaned.match(/\b(\d+)\s*pages?\b/i);
  if (pages) return Math.max(10, Math.min(120, Math.round((Number(pages[1]) * 2.5) / 5) * 5));
  return null;
}

function extractIntervalMinutes(text: string): number | null {
  const match = text.match(/\bevery\s+(\d+)\s*(min|mins|minutes|hr|hrs|hours?)\b/i);
  if (!match) return null;
  const num = Number(match[1]);
  return match[2].toLowerCase().startsWith('h') ? Math.max(15, num * 60) : Math.max(10, num);
}

function extractRecurrence(text: string, intervalMinutes: number | null): {
  recurrence: RecurrenceType;
  days: number[];
} {
  const lower = text.toLowerCase();
  if (intervalMinutes) return { recurrence: 'interval', days: [0, 1, 2, 3, 4, 5, 6] };
  if (/\bevery\s*day|daily\b/.test(lower)) return { recurrence: 'daily', days: [0, 1, 2, 3, 4, 5, 6] };
  if (/\bweekdays?\b/.test(lower)) return { recurrence: 'custom', days: [1, 2, 3, 4, 5] };
  if (/\bweekends?\b/.test(lower)) return { recurrence: 'custom', days: [0, 6] };
  if (/\bweekly|every\s+week\b/.test(lower)) return { recurrence: 'weekly', days: [new Date().getDay()] };
  return { recurrence: 'once', days: [] };
}

function cleanGoalTitle(raw: string): string {
  const cleaned = raw.replace(/^\s*(?:\d+[.)]\s*|[-*•]\s*)/, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function inferPriority(text: string, category: GoalCategory): GoalPriority {
  const lower = text.toLowerCase();
  if (/\b(urgent|asap|exam|deadline|assignment|submit|important|must|critical)\b/.test(lower)) {
    return 'high';
  }
  if (category === 'study' || category === 'work' || category === 'fitness') return 'medium';
  return 'medium';
}

export function parseNaturalLanguageGoals(
  rawText: string,
  defaultWindowStart = '09:00',
  defaultWindowEnd = '21:00'
): DraftGoalInput[] {
  const lines = rawText
    .split(/\r?\n|;\s*/)
    .flatMap((line) => {
      if (line.includes(',') && !/\bbetween\b/i.test(line) && line.split(',').length >= 2) {
        return line.split(',');
      }
      return [line];
    })
    .map(cleanGoalTitle)
    .filter((line) => line.length >= 2);

  return lines.map((line) => {
    const category = detectCategory(line);
    const intervalMinutes = extractIntervalMinutes(line);
    const timeWindow = extractTimeWindow(line);
    const explicitDuration = extractDurationMinutes(line);
    const { recurrence, days } = extractRecurrence(line, intervalMinutes);
    const verificationMethod = suggestVerification(category, line);
    const durationMinutes =
      explicitDuration ??
      (intervalMinutes ? 5 : category === 'study' || category === 'work' ? 45 : 30);

    const priority = inferPriority(line, category);
    const isShortMicro = intervalMinutes !== null || /\b(water|drink|stretch|vitamin|break)\b/i.test(line);

    let clarification: string | null = null;
    if (!explicitDuration && !timeWindow.start && !isShortMicro && category === 'other') {
      clarification = 'Set a preferred time or duration before confirming.';
    }

    return {
      id: makeId('draft'),
      title: line.replace(/\.$/, ''),
      description: '',
      category,
      startTime: timeWindow.start ?? (intervalMinutes ? defaultWindowStart : null),
      endTime: intervalMinutes ? (timeWindow.end ?? defaultWindowEnd) : null,
      deadline: /\btomorrow\b/i.test(line)
        ? toLocalDateKey(new Date(Date.now() + 86400000))
        : toLocalDateKey(),
      durationMinutes,
      recurrence,
      recurrenceDays: days,
      reminderIntervalMinutes: intervalMinutes,
      reminderEnabled: true,
      priority,
      verificationMethod,
      verificationPrompt: defaultVerificationPrompt(verificationMethod, category, line),
      clarification,
    };
  });
}

export function createGoalFromDraft(draft: DraftGoalInput): Goal {
  const now = new Date().toISOString();
  return {
    id: makeId('goal'),
    title: draft.title.trim(),
    description: draft.description.trim(),
    category: draft.category,
    startTime: draft.startTime,
    endTime: draft.endTime,
    deadline: draft.deadline,
    durationMinutes: Math.max(1, draft.durationMinutes),
    recurrence: draft.recurrence,
    recurrenceDays: draft.recurrenceDays,
    reminderIntervalMinutes: draft.reminderIntervalMinutes,
    reminderEnabled: draft.reminderEnabled,
    priority: draft.priority,
    verificationMethod: draft.verificationMethod,
    verificationPrompt:
      draft.verificationPrompt.trim() ||
      defaultVerificationPrompt(draft.verificationMethod, draft.category, draft.title),
    paused: false,
    createdAt: now,
    updatedAt: now,
  };
}

interface BusyBlock {
  start: number;
  end: number;
}

function overlaps(start: number, end: number, blocks: BusyBlock[]): boolean {
  return blocks.some((b) => start < b.end && end > b.start);
}

function findNextFreeSlot(
  preferredStart: number,
  duration: number,
  windowEnd: number,
  blocks: BusyBlock[],
  gap = 10
): number {
  let cursor = Math.ceil(preferredStart / 5) * 5;
  while (cursor + duration <= windowEnd) {
    if (!overlaps(cursor, cursor + duration, blocks)) return cursor;
    const blocking = blocks.find((b) => cursor < b.end && cursor + duration > b.start);
    if (!blocking) break;
    cursor = Math.ceil((blocking.end + gap) / 5) * 5;
  }
  return Math.min(cursor, Math.max(0, 23 * 60 + 59 - duration));
}

function makeCommitment(
  goal: Goal,
  dateKey: string,
  startMin: number,
  nowMs: number
): Commitment {
  const endMin = Math.min(23 * 60 + 59, startMin + Math.max(1, goal.durationMinutes));
  const scheduledStart = formatMinutesToHHMM(startMin);
  const scheduledEnd = formatMinutesToHHMM(endMin);
  const scheduledAtMs = dateTimeToEpochMs(dateKey, scheduledStart);
  const dueAtMs = dateTimeToEpochMs(dateKey, scheduledEnd);
  const nowIso = new Date(nowMs).toISOString();

  const status = nowMs > dueAtMs + 15 * 60 * 1000 ? 'missed' : 'pending';

  return {
    id: makeId('cmt'),
    goalId: goal.id,
    date: dateKey,
    scheduledStart,
    scheduledEnd,
    scheduledAtMs,
    dueAtMs,
    reminderAtMs: goal.reminderEnabled ? scheduledAtMs : null,
    snoozedUntilMs: null,
    snoozeCount: 0,
    title: goal.title,
    description: goal.description,
    category: goal.category,
    priority: goal.priority,
    durationMinutes: goal.durationMinutes,
    verificationMethod: goal.verificationMethod,
    verificationPrompt: goal.verificationPrompt,
    status,
    completedAt: null,
    focusElapsedMs: 0,
    evidenceIds: [],
    updatedAt: nowIso,
  };
}

export function goalAppliesOnDate(goal: Goal, dateKey: string): boolean {
  if (goal.paused) return false;
  if (goal.recurrence === 'once') {
    if (!goal.deadline) return true;
    return dateKey <= goal.deadline;
  }
  if (goal.recurrence === 'daily' || goal.recurrence === 'interval') return true;
  if (goal.recurrence === 'weekly' || goal.recurrence === 'custom') {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
    return goal.recurrenceDays.includes(dow);
  }
  return true;
}

export function buildDaySchedule(
  goals: Goal[],
  dateKey: string = toLocalDateKey(),
  dayStartTime = '08:00',
  dayEndTime = '22:00',
  existingCommitments: Commitment[] = [],
  nowMs: number = Date.now()
): { created: Commitment[]; conflicts: string[] } {
  const activeGoals = goals.filter((g) => !g.paused);
  const windowStart = parseHHMM(dayStartTime);
  const windowEnd = Math.max(windowStart + 60, parseHHMM(dayEndTime));
  const isToday = dateKey === toLocalDateKey(new Date(nowMs));
  const nowDate = new Date(nowMs);
  const currentMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  const existingToday = existingCommitments.filter((c) => c.date === dateKey);
  const busyBlocks: BusyBlock[] = existingToday
    .filter((c) => c.durationMinutes >= 10)
    .map((c) => ({ start: parseHHMM(c.scheduledStart), end: parseHHMM(c.scheduledEnd) }));

  const existingGoalIds = new Set(existingToday.map((c) => c.goalId));
  const created: Commitment[] = [];
  const conflicts: string[] = [];

  const fixedGoals = activeGoals.filter((g) => g.recurrence !== 'interval' && g.startTime !== null);
  const flexibleGoals = activeGoals
    .filter((g) => g.recurrence !== 'interval' && g.startTime === null)
    .sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]));
  const intervalGoals = activeGoals.filter((g) => g.recurrence === 'interval');

  for (const goal of fixedGoals) {
    if (existingGoalIds.has(goal.id) || !goalAppliesOnDate(goal, dateKey)) continue;
    const requestedStart = parseHHMM(goal.startTime!);
    const requestedEnd = requestedStart + Math.max(1, goal.durationMinutes);
    let finalStart = requestedStart;

    if (goal.durationMinutes >= 10 && overlaps(requestedStart, requestedEnd, busyBlocks)) {
      finalStart = findNextFreeSlot(requestedStart, goal.durationMinutes, windowEnd, busyBlocks, 10);
      conflicts.push(
        `"${goal.title}" overlapped at ${goal.startTime} — shifted to ${formatMinutesToHHMM(finalStart)}.`
      );
    }

    if (goal.durationMinutes >= 10) {
      busyBlocks.push({ start: finalStart, end: finalStart + goal.durationMinutes });
    }
    created.push(makeCommitment(goal, dateKey, finalStart, nowMs));
  }

  const earliestFlexStart = isToday
    ? Math.max(windowStart, Math.ceil((currentMinutes + 5) / 5) * 5)
    : windowStart;

  for (const goal of flexibleGoals) {
    if (existingGoalIds.has(goal.id) || !goalAppliesOnDate(goal, dateKey)) continue;
    const slot = findNextFreeSlot(earliestFlexStart, goal.durationMinutes, windowEnd, busyBlocks, 10);
    if (goal.durationMinutes >= 10) {
      busyBlocks.push({ start: slot, end: slot + goal.durationMinutes });
    }
    created.push(makeCommitment(goal, dateKey, slot, nowMs));
  }

  for (const goal of intervalGoals) {
    if (existingGoalIds.has(goal.id)) continue;
    const interval = Math.max(15, goal.reminderIntervalMinutes ?? 60);
    const startMin = goal.startTime ? parseHHMM(goal.startTime) : windowStart;
    const endMin = goal.endTime ? parseHHMM(goal.endTime) : windowEnd;
    const firstTick = isToday
      ? Math.max(startMin, Math.ceil((currentMinutes + 1) / interval) * interval)
      : startMin;

    let count = 0;
    for (let t = firstTick; t <= endMin && count < 12; t += interval) {
      created.push(makeCommitment(goal, dateKey, t, nowMs));
      count++;
    }
    if (count === 0) {
      created.push(
        makeCommitment(goal, dateKey, Math.min(windowEnd, Math.max(windowStart, currentMinutes + 5)), nowMs)
      );
    }
  }

  created.sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
  return { created, conflicts };
}

export function buildCommitmentsForSingleGoal(
  goal: Goal,
  dateKey: string = toLocalDateKey(),
  dayStartTime = '08:00',
  dayEndTime = '22:00',
  existingCommitments: Commitment[] = [],
  nowMs: number = Date.now()
): Commitment[] {
  return buildDaySchedule([goal], dateKey, dayStartTime, dayEndTime, existingCommitments, nowMs).created;
}
