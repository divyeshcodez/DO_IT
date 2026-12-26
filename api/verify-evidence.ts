/**
 * Vercel Serverless Function: POST /api/verify-evidence
 *
 * Ephemeral Evidence Verification — ZERO Permanent Image Storage!
 * - Accepts a compressed image (<= 1 MB raw decoded bytes), authenticates via Firebase ID token,
 *   validates MIME + magic bytes, runs vision analysis ONLY via a real vision-capable API
 *   (Gemini Vision via `GEMINI_API_KEY` — NEVER pretending text-only `sarvam-105b` analyzes images!).
 * - Discards image buffers in `finally` (including on errors & timeouts).
 * - Never writes images to disk, Firebase Cloud Storage, or Firestore Base64.
 * - Never marks a goal completed on its own — returns `suggestedStatus: 'awaiting_verification'`.
 */

import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';

const MAX_DECODED_BYTES = 1 * 1024 * 1024; // 1 MB max decoded image payload
const REQUEST_TIMEOUT_MS = 20_000;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const GEMINI_MODEL = 'gemini-2.5-flash';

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

const memoryLimiter = new Map<string, { date: string; count: number }>();

function initAdmin(): { db: Firestore | null; auth: Auth | null } {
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

function getHeader(headers: VercelRequest['headers'], name: string): string {
  const v = headers[name.toLowerCase()];
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
}

function matchesImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/webp') {
    return (
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    );
  }
  return false;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ code: 'method_not_allowed', error: 'Method not allowed.', imageDiscarded: true });
    return;
  }

  // Authenticate Firebase ID token
  const { db, auth } = initAdmin();
  const authHeader = getHeader(req.headers, 'authorization');
  if (!auth || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      code: 'auth_error',
      error: 'Sign in under Settings → Account to verify evidence.',
      imageDiscarded: true,
    });
    return;
  }

  let userId: string;
  try {
    const decoded = await auth.verifyIdToken(authHeader.slice(7).trim());
    userId = decoded.uid;
  } catch {
    res.status(401).json({
      code: 'auth_error',
      error: 'Invalid or expired sign-in session.',
      imageDiscarded: true,
    });
    return;
  }

  // Rate limiting (15 vision verifications/day/user)
  const dailyLimit = Math.max(1, Number(process.env.VISION_DAILY_REQUEST_LIMIT ?? '15') || 15);
  const todayKey = new Date().toISOString().slice(0, 10);
  let usedToday = 0;

  if (db) {
    const startUtc = new Date();
    startUtc.setUTCHours(0, 0, 0, 0);
    const snap = await db
      .collection('aiPlannerLogs')
      .where('userId', '==', userId)
      .where('model', '==', GEMINI_MODEL)
      .where('status', '==', 'success')
      .where('createdAt', '>=', Timestamp.fromDate(startUtc))
      .count()
      .get()
      .catch(() => null);
    usedToday = snap ? snap.data().count : 0;
  } else {
    const mem = memoryLimiter.get(userId);
    usedToday = mem && mem.date === todayKey ? mem.count : 0;
  }

  if (usedToday >= dailyLimit) {
    res.status(429).json({
      code: 'rate_limit',
      error: `Daily image verification limit reached (${dailyLimit}/day). Try manual review.`,
      imageDiscarded: true,
    });
    return;
  }

  // Parse request & hold ephemeral image references so we can zero/null them in `finally`
  let imageBase64: string | null = null;
  let decodedBuffer: Buffer | null = null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    let body: Record<string, unknown> = {};
    if (typeof req.body === 'string') {
      body = JSON.parse(req.body) as Record<string, unknown>;
    } else if (req.body && typeof req.body === 'object') {
      body = req.body as Record<string, unknown>;
    }

    const goalTitle = typeof body.goalTitle === 'string' ? body.goalTitle.trim().slice(0, 140) : '';
    const goalId = typeof body.goalId === 'string' ? body.goalId.trim().slice(0, 80) : '';
    const verificationPrompt =
      typeof body.verificationPrompt === 'string' ? body.verificationPrompt.trim().slice(0, 300) : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : null;

    if (!goalTitle || !goalId || !imageBase64 || !ALLOWED_MIMES.has(mimeType)) {
      res.status(400).json({
        code: 'bad_request',
        error: 'Missing goal metadata or unsupported image format (JPG, PNG, WebP only).',
        imageDiscarded: true,
      });
      return;
    }

    decodedBuffer = Buffer.from(imageBase64, 'base64');
    if (decodedBuffer.length === 0 || decodedBuffer.length > MAX_DECODED_BYTES) {
      res.status(413).json({
        code: 'file_too_large',
        error: 'Compressed image must be smaller than 1 MB.',
        imageDiscarded: true,
      });
      return;
    }

    if (!matchesImageMagicBytes(decodedBuffer, mimeType)) {
      res.status(400).json({
        code: 'invalid_image',
        error: 'Uploaded file does not match a valid image header.',
        imageDiscarded: true,
      });
      return;
    }

    // Honest vision provider check — NEVER send images to text-only `sarvam-105b`!
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      res.status(503).json({
        code: 'vision_not_configured',
        error:
          'Image verification API is not configured yet. Set GEMINI_API_KEY (free tier vision model) in Vercel Environment Variables. Note: Sarvam 105B is text-only and cannot analyze images.',
        imageDiscarded: true,
      });
      return;
    }

    const promptText = [
      'You are DOIT\'s strict accountability evidence reviewer.',
      `Goal: "${goalTitle}"`,
      verificationPrompt ? `Rule: ${verificationPrompt}` : '',
      'Inspect the image honestly. NEVER claim you can verify an action that is unobservable in a single photo (e.g., drinking water earlier, total study time, or honesty).',
      'Return ONLY valid JSON: {"outcome":"supported|inconclusive|rejected","confidence":0.0,"feedback":"1-2 concise sentences"}',
    ]
      .filter(Boolean)
      .join('\n');

    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: promptText },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: imageBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 256,
            responseMimeType: 'application/json',
          },
        }),
        signal: controller.signal,
      }
    );

    const latencyMs = Date.now() - startedAt;

    if (!upstream.ok) {
      if (db) {
        await db.collection('aiPlannerLogs').add({
          userId,
          model: GEMINI_MODEL,
          status: upstream.status === 429 ? 'rate_limited' : 'error',
          latencyMs,
          errorCode: `vision_http_${upstream.status}`,
          createdAt: Timestamp.now(),
        }).catch(() => {});
      }
      res.status(upstream.status === 429 ? 429 : 502).json({
        code: upstream.status === 429 ? 'rate_limit' : 'upstream_error',
        error:
          upstream.status === 429
            ? 'Vision API quota/rate limit reached. Image was discarded — try manual review.'
            : `Vision verification returned HTTP ${upstream.status}. Image was discarded.`,
        imageDiscarded: true,
      });
      return;
    }

    const data = (await upstream.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = JSON.parse(rawText) as {
      outcome?: unknown;
      confidence?: unknown;
      feedback?: unknown;
    };

    const outcome =
      parsed.outcome === 'supported' || parsed.outcome === 'rejected'
        ? parsed.outcome
        : 'inconclusive';
    const confidence =
      typeof parsed.confidence === 'number'
        ? Math.max(0, Math.min(1, parsed.confidence))
        : 0;
    const feedback =
      typeof parsed.feedback === 'string' && parsed.feedback.trim()
        ? parsed.feedback.trim().slice(0, 260)
        : 'Image checked and discarded. Manual review still required.';

    if (db) {
      await db.collection('aiPlannerLogs').add({
        userId,
        model: GEMINI_MODEL,
        status: 'success',
        latencyMs,
        errorCode: null,
        createdAt: Timestamp.now(),
      }).catch(() => {});
    } else {
      memoryLimiter.set(userId, { date: todayKey, count: usedToday + 1 });
    }

    // IMPORTANT: Never auto-complete the goal solely because AI verification ran!
    res.status(200).json({
      outcome,
      confidence,
      feedback,
      provider: GEMINI_MODEL,
      checkedAt: new Date().toISOString(),
      suggestedStatus: outcome === 'rejected' ? 'rejected' : 'awaiting_verification',
      imageDiscarded: true,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      res.status(504).json({
        code: 'timeout',
        error: 'Vision verification timed out (20s). Image was discarded.',
        imageDiscarded: true,
      });
      return;
    }
    res.status(502).json({
      code: 'verification_error',
      error: 'Could not verify image. The image was discarded — please review manually.',
      imageDiscarded: true,
    });
  } finally {
    clearTimeout(timeoutId);
    // Explicitly discard temporary image buffer & string reference
    if (decodedBuffer) {
      decodedBuffer.fill(0);
      decodedBuffer = null;
    }
    imageBase64 = null;
  }
}
