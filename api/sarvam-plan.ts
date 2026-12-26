/**
 * Vercel Serverless Function: POST /api/sarvam-plan
 *
 * Architecture:
 * - Hosted on Vercel serverless runtime.
 * - SARVAM_API_KEY is read strictly from Vercel Environment Variables (server-only, never VITE_*).
 * - Uses existing Firestore collection `aiPlannerLogs` (via firebase-admin when
 *   FIREBASE_SERVICE_ACCOUNT_JSON is configured) to enforce 25/day/user and log metadata only.
 * - Never logs API keys or raw user goal text.
 * - Never returns mock/fake AI output on error.
 */

import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';

const SARVAM_ENDPOINT = 'https://api.sarvam.ai/v2/chat/completions';
const SARVAM_MODEL = 'sarvam-105b';
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_OUTPUT_TOKENS = 1200; // Protects 1,000-credit budget while fitting reasoning + JSON
const MAX_INPUT_CHARS = 1500;
const MAX_EXISTING_COMMITMENTS = 16;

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

interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelResponse {
  status(code: number): VercelResponse;
  setHeader(name: string, value: string): VercelResponse;
  json(body: unknown): void;
  end(): void;
}

interface UsageMeta {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

// Lightweight per-instance fallback limiter when Firestore Admin credentials aren't set yet
const memoryCounter = new Map<string, { date: string; count: number }>();

function initFirebaseAdmin(): { db: Firestore | null; auth: Auth | null } {
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (getApps().length === 0) {
    if (serviceAccountRaw) {
      try {
        const parsed = JSON.parse(serviceAccountRaw) as ServiceAccount;
        initializeApp({
          credential: cert(parsed),
          projectId: parsed.projectId ?? projectId,
        });
      } catch {
        return { db: null, auth: null };
      }
    } else if (projectId) {
      // Verifies Firebase ID tokens via Google public certs without needing a private key
      initializeApp({ projectId });
    } else {
      return { db: null, auth: null };
    }
  }

  return {
    db: serviceAccountRaw ? getFirestore() : null,
    auth: getAuth(),
  };
}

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

function getHeader(headers: VercelRequest['headers'], name: string): string {
  const value = headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ code: 'method_not_allowed', error: 'Method not allowed.' });
    return;
  }

  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      code: 'not_configured',
      error:
        'SARVAM_API_KEY is not configured in Vercel Environment Variables (server-only, no VITE_ prefix).',
    });
    return;
  }

  const dailyLimit = Math.max(1, Number(process.env.AI_DAILY_REQUEST_LIMIT ?? '15') || 15);
  const { db, auth } = initFirebaseAdmin();

  // Authenticate Firebase ID token if provided (required when Firebase Auth is active)
  const authHeader = getHeader(req.headers, 'authorization');
  let userId: string | null = null;
  if (auth && authHeader.startsWith('Bearer ')) {
    const idToken = authHeader.slice(7).trim();
    try {
      const decoded = await auth.verifyIdToken(idToken);
      userId = decoded.uid;
    } catch {
      res.status(401).json({
        code: 'auth_error',
        error: 'Invalid or expired Firebase sign-in session. Please sign in again.',
      });
      return;
    }
  } else {
    res.status(401).json({
      code: 'auth_error',
      error: 'Please sign in under Settings → Account to use Sarvam AI daily planning.',
    });
    return;
  }

  // Enforce daily request limit (Firestore `aiPlannerLogs` when Admin SDK credentials exist; memory fallback otherwise)
  const todayKey = new Date().toISOString().slice(0, 10);
  let usedToday = 0;

  if (db) {
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);
    const snap = await db
      .collection('aiPlannerLogs')
      .where('userId', '==', userId)
      .where('status', '==', 'success')
      .where('createdAt', '>=', Timestamp.fromDate(startOfUtcDay))
      .count()
      .get();
    usedToday = snap.data().count;
  } else {
    const entry = memoryCounter.get(userId);
    usedToday = entry && entry.date === todayKey ? entry.count : 0;
  }

  const logUsage = async (
    status: 'success' | 'error' | 'rate_limited' | 'timeout' | 'invalid_output',
    latencyMs: number,
    errorCode: string | null,
    usage?: UsageMeta
  ) => {
    if (!db) return;
    try {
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
      // Non-fatal metadata log error
    }
  };

  if (usedToday >= dailyLimit) {
    await logUsage('rate_limited', 0, 'daily_limit_exceeded');
    res.status(429).json({
      code: 'daily_limit_exceeded',
      error: `Daily AI planning limit reached (${dailyLimit}/day). Try again tomorrow or parse locally.`,
      remainingToday: 0,
    });
    return;
  }

  // Parse request payload
  let body: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      res.status(400).json({ code: 'bad_request', error: 'Invalid JSON request body.' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body as Record<string, unknown>;
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, MAX_INPUT_CHARS) : '';
  if (!prompt) {
    res.status(400).json({ code: 'bad_request', error: 'Please enter at least one goal.' });
    return;
  }

  const currentDate = isValidDate(body.currentDate) ? body.currentDate : todayKey;
  const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : 'Asia/Kolkata';
  const dayStartTime = isValidHHMM(body.dayStartTime) ? body.dayStartTime : '08:00';
  const dayEndTime = isValidHHMM(body.dayEndTime) ? body.dayEndTime : '22:00';

  const existing = (Array.isArray(body.existingCommitments) ? body.existingCommitments : [])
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
      let upstreamErrText = '';
      try {
        upstreamErrText = (await upstream.text()).slice(0, 400).toLowerCase();
      } catch {
        // ignore body read error
      }

      if (upstream.status === 401 || upstream.status === 403) {
        await logUsage('error', latencyMs, `upstream_${upstream.status}`);
        res.status(502).json({
          code: 'auth_error',
          error: 'Invalid Sarvam API key. Verify SARVAM_API_KEY in Vercel Project Settings → Environment Variables.',
        });
        return;
      }
      if (
        upstream.status === 402 ||
        upstreamErrText.includes('insufficient') ||
        upstreamErrText.includes('credit') ||
        upstreamErrText.includes('quota exceeded')
      ) {
        await logUsage('rate_limited', latencyMs, 'insufficient_credits');
        res.status(402).json({
          code: 'insufficient_credits',
          error: 'Insufficient Sarvam AI credits. Add credits in your Sarvam dashboard or click "Parse locally".',
        });
        return;
      }
      if (upstream.status === 429) {
        await logUsage('rate_limited', latencyMs, 'upstream_429');
        res.status(429).json({
          code: 'rate_limit',
          error: 'Sarvam AI rate limit reached. Please wait a moment and try again.',
        });
        return;
      }
      await logUsage('error', latencyMs, `upstream_${upstream.status}`);
      res.status(502).json({
        code: 'upstream_error',
        error: `Sarvam AI returned HTTP ${upstream.status}. Please try again shortly.`,
      });
      return;
    }

    const payload = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: UsageMeta;
    };
    const content = payload.choices?.[0]?.message?.content;
    const usage = payload.usage;

    if (typeof content !== 'string' || !content.trim()) {
      await logUsage('invalid_output', latencyMs, 'empty_content', usage);
      res.status(502).json({
        code: 'invalid_response',
        error: 'Sarvam AI returned an empty response.',
      });
      return;
    }

    let validated;
    try {
      validated = sanitizePlan(extractJsonObject(content));
    } catch (parseErr) {
      await logUsage('invalid_output', latencyMs, 'schema_validation_failed', usage);
      res.status(502).json({
        code: 'invalid_response',
        error:
          parseErr instanceof Error
            ? `Could not validate AI plan: ${parseErr.message}`
            : 'Sarvam AI returned invalid structured output.',
      });
      return;
    }

    await logUsage('success', latencyMs, null, usage);
    if (!db) {
      memoryCounter.set(userId, { date: todayKey, count: usedToday + 1 });
    }

    res.status(200).json({
      ...validated,
      meta: {
        model: SARVAM_MODEL,
        latencyMs,
        usage: usage ?? null,
        remainingToday: Math.max(0, dailyLimit - usedToday - 1),
      },
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    if (err instanceof Error && err.name === 'AbortError') {
      await logUsage('timeout', latencyMs, 'request_timeout');
      res.status(504).json({
        code: 'timeout',
        error: 'Sarvam AI took too long to respond (25s timeout). Try again or parse locally.',
      });
      return;
    }
    await logUsage('error', latencyMs, 'network_error');
    res.status(502).json({
      code: 'network_error',
      error: 'Unable to reach Sarvam AI right now. Check connectivity and try again.',
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
