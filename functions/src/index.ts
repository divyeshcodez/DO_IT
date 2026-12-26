/**
 * DOIT — Firebase Cloud Functions (2nd Generation)
 *
 * Exports:
 * - sarvamPlan: Authenticated callable function invoking Sarvam V2 Chat Completions (sarvam-105b)
 *               with Secret Manager (`SARVAM_API_KEY`), 25/day/user Firestore rate limit,
 *               strict JSON schema validation, 25s timeout, and metadata-only logging.
 * - dispatchReminders: Scheduled job (every 1 minute) delivering due reminderJobs via FCM.
 * - snoozeReminder: Authenticated callable function to snooze a reminderJob & commitment.
 *
 * Secret configuration:
 *   firebase functions:secrets:set SARVAM_API_KEY
 */

import * as admin from 'firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { defineInt, defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

admin.initializeApp();
const db = admin.firestore();

const sarvamApiKey = defineSecret('SARVAM_API_KEY');
const aiDailyLimit = defineInt('AI_DAILY_REQUEST_LIMIT', { default: 25 });

const SARVAM_ENDPOINT = 'https://api.sarvam.ai/v2/chat/completions';
const SARVAM_MODEL = 'sarvam-105b';
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_OUTPUT_TOKENS = 2048;
const MAX_INPUT_CHARS = 2000;
const MAX_EXISTING_COMMITMENTS = 24;

const ALLOWED_CATEGORIES = new Set([
  'study',
  'health',
  'fitness',
  'work',
  'reading',
  'personal',
  'other',
]);

const CATEGORY_ALIASES: Record<string, string> = {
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

const ALLOWED_RECURRENCE = new Set(['once', 'daily', 'weekly', 'custom', 'interval']);
const ALLOWED_PRIORITY = new Set(['low', 'medium', 'high']);
const ALLOWED_VERIFICATION = new Set(['self', 'timer', 'camera', 'upload', 'ai_future']);

const VERIFICATION_ALIASES: Record<string, string> = {
  self_confirmation: 'self',
  self_confirm: 'self',
  focus_timer: 'timer',
  camera_evidence: 'camera',
  photo_upload: 'upload',
  ai_verification: 'ai_future',
};

const SYSTEM_PROMPT = `You are DOIT's daily accountability planner. Convert user goals (English, Hindi, or Hinglish) into a realistic, non-overlapping daily plan.

Rules:
- Return ONLY valid JSON matching the exact schema below.
- Never invent IDs, completion states, or evidence.
- Never modify or remove existing commitments; schedule around them.
- Detect intervals (e.g. "every 30 minutes from 9 AM to 9 PM"), durations, times, deadlines, and vague/ambiguous inputs.
- If essential info (time or duration) is missing, still suggest a sensible default and add a short clarification question in "clarifications".
- Explain any overlapping requested times in "conflicts".

Schema:
{
  "goals": [
    {
      "title": "concise goal title",
      "category": "study|health|fitness|work|reading|personal|other",
      "duration_minutes": 30,
      "start_time": "HH:MM or null",
      "end_time": "HH:MM or null (only for interval goals)",
      "deadline": "YYYY-MM-DD or null",
      "recurrence": "once|daily|weekly|custom|interval",
      "reminder_interval_minutes": "number or null",
      "verification_method": "self|timer|camera|upload",
      "priority": "low|medium|high"
    }
  ],
  "schedule": [
    { "title": "goal title", "start_time": "HH:MM", "end_time": "HH:MM", "note": "short reason" }
  ],
  "conflicts": ["plain explanation of any overlap or shifted time"],
  "clarifications": ["short question if time/duration/detail is ambiguous"],
  "summary": "1 concise sentence summarizing the plan"
}`;

function isValidHHMM(val: unknown): val is string {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

function isValidDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function normalizeCategory(val: unknown): string {
  if (typeof val !== 'string') return 'other';
  const k = val.trim().toLowerCase();
  if (ALLOWED_CATEGORIES.has(k)) return k;
  return CATEGORY_ALIASES[k] ?? 'other';
}

function normalizeVerification(val: unknown): string {
  if (typeof val !== 'string') return 'self';
  const k = val.trim().toLowerCase();
  if (ALLOWED_VERIFICATION.has(k)) return k;
  return VERIFICATION_ALIASES[k] ?? 'self';
}

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1));
    }
    throw new Error('Model did not return valid JSON.');
  }
}

function sanitizePlan(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI response is not a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  const rawGoals = Array.isArray(obj.goals) ? obj.goals : [];

  const goals = rawGoals
    .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
    .slice(0, 12)
    .map((g) => {
      const title = typeof g.title === 'string' ? g.title.trim().slice(0, 120) : '';
      if (!title) return null;
      const durationRaw = Number(g.duration_minutes);
      const duration_minutes = Number.isFinite(durationRaw)
        ? Math.max(1, Math.min(480, Math.round(durationRaw)))
        : 30;
      const intervalRaw =
        g.reminder_interval_minutes === null || g.reminder_interval_minutes === undefined
          ? null
          : Number(g.reminder_interval_minutes);
      const reminder_interval_minutes =
        intervalRaw !== null && Number.isFinite(intervalRaw) && intervalRaw >= 10
          ? Math.min(360, Math.round(intervalRaw))
          : null;
      const recRaw = typeof g.recurrence === 'string' ? g.recurrence.toLowerCase() : 'once';
      const recurrence = ALLOWED_RECURRENCE.has(recRaw)
        ? recRaw
        : reminder_interval_minutes
          ? 'interval'
          : 'once';
      const priRaw = typeof g.priority === 'string' ? g.priority.toLowerCase() : 'medium';
      const priority = ALLOWED_PRIORITY.has(priRaw) ? priRaw : 'medium';

      return {
        title,
        category: normalizeCategory(g.category),
        duration_minutes,
        start_time: isValidHHMM(g.start_time) ? g.start_time : null,
        end_time: isValidHHMM(g.end_time) ? g.end_time : null,
        deadline: isValidDate(g.deadline) ? g.deadline : null,
        recurrence,
        reminder_interval_minutes,
        verification_method: normalizeVerification(g.verification_method),
        priority,
      };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null);

  if (goals.length === 0) {
    throw new Error('AI response did not include any valid goals.');
  }

  const schedule = (Array.isArray(obj.schedule) ? obj.schedule : [])
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .slice(0, 24)
    .map((s) => ({
      title: typeof s.title === 'string' ? s.title.trim().slice(0, 120) : '',
      start_time: isValidHHMM(s.start_time) ? s.start_time : '',
      end_time: isValidHHMM(s.end_time) ? s.end_time : '',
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
      : `Suggested plan with ${goals.length} goal${goals.length === 1 ? '' : 's'}.`;

  return { goals, schedule, conflicts, clarifications, summary };
}

interface UsageMeta {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

async function logAiUsage(
  userId: string,
  status: 'success' | 'error' | 'rate_limited' | 'timeout' | 'invalid_output',
  latencyMs: number,
  errorCode: string | null,
  usage?: UsageMeta
): Promise<void> {
  try {
    // Metadata ONLY — never log API keys or raw user goal text.
    await db.collection('aiPlannerLogs').add({
      userId,
      model: SARVAM_MODEL,
      status,
      latencyMs,
      promptTokens: usage?.prompt_tokens ?? null,
      completionTokens: usage?.completion_tokens ?? null,
      totalTokens: usage?.total_tokens ?? null,
      errorCode,
      createdAt: Timestamp.now(),
    });
  } catch {
    // Non-fatal logging error
  }
}

export const sarvamPlan = onCall(
  {
    region: 'asia-south1',
    timeoutSeconds: 30,
    secrets: [sarvamApiKey],
    cors: true,
  },
  async (request) => {
    // Require Firebase Authentication
    if (!request.auth?.uid) {
      throw new HttpsError(
        'unauthenticated',
        'Please sign in to use Sarvam AI daily planning.'
      );
    }

    const userId = request.auth.uid;
    const apiKey = sarvamApiKey.value();
    if (!apiKey) {
      throw new HttpsError(
        'failed-precondition',
        'SARVAM_API_KEY is not configured in Firebase Secret Manager.'
      );
    }

    // Enforce configurable daily request limit (default: 25/day/user)
    const dailyLimit = Math.max(1, aiDailyLimit.value());
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);

    const usageSnapshot = await db
      .collection('aiPlannerLogs')
      .where('userId', '==', userId)
      .where('status', '==', 'success')
      .where('createdAt', '>=', Timestamp.fromDate(startOfUtcDay))
      .count()
      .get();

    const usedToday = usageSnapshot.data().count;
    if (usedToday >= dailyLimit) {
      await logAiUsage(userId, 'rate_limited', 0, 'daily_limit_exceeded');
      throw new HttpsError(
        'resource-exhausted',
        `Daily AI planning limit reached (${dailyLimit}/day). Try again tomorrow or parse locally.`
      );
    }

    const data = (request.data ?? {}) as Record<string, unknown>;
    const prompt =
      typeof data.prompt === 'string' ? data.prompt.trim().slice(0, MAX_INPUT_CHARS) : '';
    if (!prompt) {
      throw new HttpsError('invalid-argument', 'Please enter at least one goal.');
    }

    const currentDate = isValidDate(data.currentDate)
      ? data.currentDate
      : new Date().toISOString().slice(0, 10);
    const timezone = typeof data.timezone === 'string' ? data.timezone.slice(0, 64) : 'Asia/Kolkata';
    const dayStartTime = isValidHHMM(data.dayStartTime) ? data.dayStartTime : '08:00';
    const dayEndTime = isValidHHMM(data.dayEndTime) ? data.dayEndTime : '22:00';

    const existing = (Array.isArray(data.existingCommitments) ? data.existingCommitments : [])
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .slice(0, MAX_EXISTING_COMMITMENTS)
      .map((c) => ({
        title: typeof c.title === 'string' ? c.title.slice(0, 80) : '',
        start_time: isValidHHMM(c.start_time) ? c.start_time : '',
        end_time: isValidHHMM(c.end_time) ? c.end_time : '',
      }))
      .filter((c) => c.title && c.start_time && c.end_time);

    const userContext = JSON.stringify({
      date: currentDate,
      timezone,
      available_window: `${dayStartTime}-${dayEndTime}`,
      existing_commitments: existing,
      goals_text: prompt,
    });

    const startedAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const upstream = await fetch(SARVAM_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify({
          model: SARVAM_MODEL,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userContext },
          ],
          reasoning_effort: 'low',
          temperature: 0.2,
          max_tokens: MAX_OUTPUT_TOKENS,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - startedAt;

      if (!upstream.ok) {
        if (upstream.status === 401 || upstream.status === 403) {
          await logAiUsage(userId, 'error', latencyMs, `upstream_${upstream.status}`);
          throw new HttpsError(
            'failed-precondition',
            'Sarvam AI authentication failed. Check SARVAM_API_KEY in Firebase Secret Manager.'
          );
        }
        if (upstream.status === 429) {
          await logAiUsage(userId, 'rate_limited', latencyMs, 'upstream_429');
          throw new HttpsError(
            'resource-exhausted',
            'Sarvam AI rate limit or quota reached. Please wait a moment and try again.'
          );
        }
        await logAiUsage(userId, 'error', latencyMs, `upstream_${upstream.status}`);
        throw new HttpsError(
          'unavailable',
          `Sarvam AI returned HTTP ${upstream.status}. Please try again shortly.`
        );
      }

      const payload = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: UsageMeta;
      };

      const content = payload.choices?.[0]?.message?.content;
      const usage = payload.usage;

      if (typeof content !== 'string' || !content.trim()) {
        await logAiUsage(userId, 'invalid_output', latencyMs, 'empty_content', usage);
        throw new HttpsError('internal', 'Sarvam AI returned an empty response.');
      }

      let validated;
      try {
        validated = sanitizePlan(extractJsonObject(content));
      } catch (parseErr) {
        await logAiUsage(userId, 'invalid_output', latencyMs, 'schema_validation_failed', usage);
        throw new HttpsError(
          'internal',
          parseErr instanceof Error
            ? `Could not validate AI plan: ${parseErr.message}`
            : 'Sarvam AI returned invalid structured output.'
        );
      }

      await logAiUsage(userId, 'success', latencyMs, null, usage);
      return {
        ...validated,
        meta: {
          model: SARVAM_MODEL,
          latencyMs,
          usage: usage ?? null,
          remainingToday: Math.max(0, dailyLimit - usedToday - 1),
        },
      };
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      const latencyMs = Date.now() - startedAt;
      if (err instanceof Error && err.name === 'AbortError') {
        await logAiUsage(userId, 'timeout', latencyMs, 'request_timeout');
        throw new HttpsError(
          'deadline-exceeded',
          'Sarvam AI took too long to respond (25s timeout). Try again or parse locally.'
        );
      }
      await logAiUsage(userId, 'error', latencyMs, 'network_error');
      throw new HttpsError(
        'unavailable',
        'Unable to reach Sarvam AI right now. Check connectivity and try again.'
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
);

/**
 * Scheduled Cloud Function delivering due FCM reminders every minute.
 * Deactivates invalid/unregistered FCM tokens automatically.
 */
export const dispatchReminders = onSchedule(
  {
    schedule: 'every 1 minutes',
    region: 'asia-south1',
  },
  async () => {
    const nowMs = Date.now();
    const dueSnap = await db
      .collectionGroup('reminderJobs')
      .where('status', '==', 'scheduled')
      .where('sendAtMs', '<=', nowMs)
      .limit(50)
      .get();

    if (dueSnap.empty) return;

    for (const jobDoc of dueSnap.docs) {
      const job = jobDoc.data() as {
        userId: string;
        commitmentId: string;
        title: string;
        body: string;
        attempts?: number;
      };

      const tokensSnap = await db
        .collection('users')
        .doc(job.userId)
        .collection('fcmTokens')
        .where('active', '==', true)
        .get();

      const tokens = tokensSnap.docs.map((d) => d.data().token as string).filter(Boolean);
      if (tokens.length === 0) {
        await jobDoc.ref.update({
          status: 'failed',
          attempts: (job.attempts ?? 0) + 1,
          lastError: 'No active FCM tokens for user.',
          updatedAt: Timestamp.now(),
        });
        continue;
      }

      const response = await admin.messaging().sendEachForMulticast({
        tokens,
        notification: {
          title: job.title || 'DOIT Reminder',
          body: job.body || "You committed to this. Let's get it done.",
        },
        data: {
          commitmentId: job.commitmentId,
          jobId: jobDoc.id,
          url: `/?commitment=${encodeURIComponent(job.commitmentId)}&action=start`,
        },
      });

      // Mark dead/expired tokens inactive
      response.responses.forEach((res, idx) => {
        if (
          !res.success &&
          (res.error?.code === 'messaging/registration-token-not-registered' ||
            res.error?.code === 'messaging/invalid-registration-token')
        ) {
          const deadDoc = tokensSnap.docs[idx];
          if (deadDoc) {
            void deadDoc.ref.update({
              active: false,
              lastError: res.error.code,
              updatedAt: Timestamp.now(),
            });
          }
        }
      });

      await jobDoc.ref.update({
        status: response.successCount > 0 ? 'sent' : 'failed',
        attempts: (job.attempts ?? 0) + 1,
        sentAt: response.successCount > 0 ? Timestamp.now() : null,
        updatedAt: Timestamp.now(),
      });
    }
  }
);

/**
 * Authenticated callable helper to snooze a scheduled reminder.
 */
export const snoozeReminder = onCall(
  {
    region: 'asia-south1',
    cors: true,
  },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Authentication required to snooze reminders.');
    }
    const userId = request.auth.uid;
    const { commitmentId, snoozeMinutes = 10 } = (request.data ?? {}) as {
      commitmentId?: string;
      snoozeMinutes?: number;
    };
    if (!commitmentId) {
      throw new HttpsError('invalid-argument', 'commitmentId is required.');
    }

    const mins = Math.max(1, Math.min(120, Number(snoozeMinutes) || 10));
    const sendAtMs = Date.now() + mins * 60 * 1000;

    await db
      .collection('users')
      .doc(userId)
      .collection('commitments')
      .doc(commitmentId)
      .set(
        {
          snoozedUntilMs: sendAtMs,
          reminderAtMs: sendAtMs,
          status: 'pending',
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

    await db
      .collection('users')
      .doc(userId)
      .collection('reminderJobs')
      .doc(`job_${commitmentId}`)
      .set(
        {
          userId,
          commitmentId,
          sendAtMs,
          status: 'scheduled',
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );

    return { ok: true, sendAtMs };
  }
);
