import { httpsCallable } from 'firebase/functions';
import { validateAiPlanPayload, type ValidatedAiPlan } from '../lib/aiPlannerSchema';
import { getFirebaseAuth, getFirebaseFunctions, isFirebaseConfigured } from '../lib/firebaseClient';
import type { Commitment, SupportedLocale } from '../lib/types';

/**
 * Sarvam AI Planning Service (Firebase Cloud Functions v2)
 *
 * Security rule:
 * - Never place SARVAM_API_KEY in frontend code or public env vars.
 * - All requests invoke the authenticated Firebase callable function `sarvamPlan`.
 * - Never silently falls back to fake AI output on error.
 */

export type SarvamErrorCode =
  | 'not_configured'
  | 'auth_error'
  | 'rate_limit'
  | 'daily_limit_exceeded'
  | 'timeout'
  | 'invalid_response'
  | 'network_error'
  | 'upstream_error'
  | 'duplicate_request';

export class SarvamPlanError extends Error {
  readonly code: SarvamErrorCode;

  constructor(code: SarvamErrorCode, message: string) {
    super(message);
    this.name = 'SarvamPlanError';
    this.code = code;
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
    configured: false, // Only true once live `sarvamPlan` secret & deployment succeed
    provider: 'sarvam-ai',
    model: 'sarvam-105b',
    endpointConfigured: isFirebaseConfigured,
    capabilities: {
      goalUnderstanding: isFirebaseConfigured,
      dailyPlanning: isFirebaseConfigured,
      accountabilityAssistant: false,
      indianLanguages: ['en-IN', 'hi-IN', 'ta-IN', 'te-IN', 'kn-IN', 'mr-IN', 'bn-IN', 'gu-IN'],
    },
    reason: isFirebaseConfigured
      ? 'Firebase callable `sarvamPlan` ready. Ensure SARVAM_API_KEY is stored via Firebase Secret Manager and functions are deployed.'
      : 'Configure VITE_FIREBASE_* in .env.local, deploy `sarvamPlan`, and set SARVAM_API_KEY via Firebase Secret Manager.',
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

function mapFirebaseErrorCode(rawCode: string): SarvamErrorCode {
  if (rawCode.includes('unauthenticated')) return 'auth_error';
  if (rawCode.includes('failed-precondition')) return 'not_configured';
  if (rawCode.includes('resource-exhausted')) return 'rate_limit';
  if (rawCode.includes('deadline-exceeded')) return 'timeout';
  if (rawCode.includes('invalid-argument')) return 'invalid_response';
  if (rawCode.includes('unavailable')) return 'network_error';
  return 'upstream_error';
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

  const functions = getFirebaseFunctions();
  const auth = getFirebaseAuth();

  if (!isFirebaseConfigured || !functions || !auth) {
    throw new SarvamPlanError(
      'not_configured',
      'Firebase backend is not configured yet. Add VITE_FIREBASE_* to .env.local and deploy `sarvamPlan` — or click "Parse locally" below.'
    );
  }

  if (!auth.currentUser) {
    throw new SarvamPlanError(
      'auth_error',
      'Sign in under Settings → Account to use Sarvam AI daily planning (enforces your 25/day limit).'
    );
  }

  inFlight = true;
  try {
    const callPlan = httpsCallable<Record<string, unknown>, unknown>(functions, 'sarvamPlan', {
      timeout: 28_000,
    });

    const result = await callPlan({
      prompt: input.prompt.trim().slice(0, 2000),
      currentDate: input.currentDate,
      timezone: input.timezone,
      dayStartTime: input.dayStartTime,
      dayEndTime: input.dayEndTime,
      existingCommitments: input.existingCommitments.slice(0, 24).map((c) => ({
        title: c.title,
        start_time: c.scheduledStart,
        end_time: c.scheduledEnd,
      })),
    });

    return validateAiPlanPayload(result.data, input.dayStartTime, input.dayEndTime);
  } catch (err) {
    if (err instanceof SarvamPlanError) throw err;
    const fbErr = err as { code?: string; message?: string };
    const code = mapFirebaseErrorCode(fbErr.code ?? '');
    const msg =
      typeof fbErr.message === 'string' && fbErr.message.trim()
        ? fbErr.message
        : 'Unable to reach Sarvam AI right now. Try again or parse locally.';
    throw new SarvamPlanError(code, msg);
  } finally {
    inFlight = false;
  }
}
