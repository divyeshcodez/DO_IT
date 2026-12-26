import { validateAiPlanPayload, type ValidatedAiPlan } from '../lib/aiPlannerSchema';
import { getFirebaseAuth, isFirebaseConfigured } from '../lib/firebaseClient';
import type { Commitment, SupportedLocale } from '../lib/types';

/**
 * Sarvam AI Planning Service (Vercel Serverless API Route)
 *
 * Security rule:
 * - Never place SARVAM_API_KEY in frontend code or VITE_* env vars.
 * - Calls same-origin POST /api/sarvam-plan with the user's Firebase ID token.
 * - Never silently falls back to fake AI output on error.
 */

export type SarvamErrorCode =
  | 'not_configured'
  | 'auth_error'
  | 'insufficient_credits'
  | 'rate_limit'
  | 'daily_limit_exceeded'
  | 'timeout'
  | 'invalid_response'
  | 'network_error'
  | 'upstream_error'
  | 'duplicate_request';

export class SarvamPlanError extends Error {
  readonly code: SarvamErrorCode;
  readonly status?: number;

  constructor(code: SarvamErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'SarvamPlanError';
    this.code = code;
    this.status = status;
  }
}

export interface AIProviderStatus {
  configured: boolean;
  provider: 'sarvam-ai';
  model: 'sarvam-105b';
  endpointConfigured: boolean;
  capabilities: {
    goalUnderstanding: boolean;
    dailyPlanning: boolean;
    indianLanguages: SupportedLocale[];
    accountabilityAssistant: boolean;
  };
  reason: string;
}

export function getSarvamStatus(): AIProviderStatus {
  return {
    configured: false, // Verified only after live Vercel SARVAM_API_KEY call succeeds
    provider: 'sarvam-ai',
    model: 'sarvam-105b',
    endpointConfigured: isFirebaseConfigured,
    capabilities: {
      goalUnderstanding: isFirebaseConfigured,
      dailyPlanning: isFirebaseConfigured,
      accountabilityAssistant: false,
      indianLanguages: ['en-IN', 'hi-IN', 'ta-IN', 'te-IN', 'kn-IN', 'mr-IN', 'bn-IN', 'gu-IN'],
    },
    reason:
      'Calls Vercel serverless route /api/sarvam-plan. Set SARVAM_API_KEY in Vercel Project Settings → Environment Variables (no VITE_ prefix).',
  };
}

let inFlight = false;

export interface RequestSarvamPlanInput {
  prompt: string;
  currentDate: string;
  timezone: string;
  dayStartTime: string;
  dayEndTime: string;
  existingCommitments: Commitment[];
}

export async function requestSarvamPlan(
  input: RequestSarvamPlanInput
): Promise<ValidatedAiPlan> {
  if (inFlight) {
    throw new SarvamPlanError(
      'duplicate_request',
      'A planning request is already running. Please wait a moment.'
    );
  }

  const auth = getFirebaseAuth();
  if (!isFirebaseConfigured || !auth) {
    throw new SarvamPlanError(
      'not_configured',
      'Firebase Auth is not configured yet. Check VITE_FIREBASE_* environment variables.'
    );
  }

  if (!auth.currentUser) {
    throw new SarvamPlanError(
      'auth_error',
      'Sign in under Settings → Account to use Sarvam AI daily planning (protects your daily request limit).'
    );
  }

  const idToken = await auth.currentUser.getIdToken();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 28_000);
  inFlight = true;

  try {
    const res = await fetch('/api/sarvam-plan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        prompt: input.prompt.trim().slice(0, 1500),
        currentDate: input.currentDate,
        timezone: input.timezone,
        dayStartTime: input.dayStartTime,
        dayEndTime: input.dayEndTime,
        existingCommitments: input.existingCommitments.slice(0, 16).map((c) => ({
          title: c.title,
          start_time: c.scheduledStart,
          end_time: c.scheduledEnd,
        })),
      }),
      signal: controller.signal,
    });

    let payload: Record<string, unknown> = {};
    try {
      payload = (await res.json()) as Record<string, unknown>;
    } catch {
      throw new SarvamPlanError(
        'invalid_response',
        `Sarvam AI endpoint returned unreadable output (HTTP ${res.status}).`,
        res.status
      );
    }

    if (!res.ok) {
      const code = (typeof payload.code === 'string'
        ? payload.code
        : res.status === 401 || res.status === 403
          ? 'auth_error'
          : res.status === 402
            ? 'insufficient_credits'
            : res.status === 429
              ? 'rate_limit'
              : res.status === 503
                ? 'not_configured'
                : res.status === 504
                  ? 'timeout'
                  : 'upstream_error') as SarvamErrorCode;

      const msg =
        typeof payload.error === 'string'
          ? payload.error
          : `Sarvam AI request failed (HTTP ${res.status}).`;

      throw new SarvamPlanError(code, msg, res.status);
    }

    return validateAiPlanPayload(payload, input.dayStartTime, input.dayEndTime);
  } catch (err) {
    if (err instanceof SarvamPlanError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new SarvamPlanError(
        'timeout',
        'Request timed out waiting for Sarvam AI. Try again or parse locally.'
      );
    }
    throw new SarvamPlanError(
      'network_error',
      'Unable to reach /api/sarvam-plan. When running locally, use `vercel dev` or deploy to Vercel.'
    );
  } finally {
    window.clearTimeout(timer);
    inFlight = false;
  }
}
