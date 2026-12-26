import { getFirebaseAuth, isFirebaseConfigured } from '../lib/firebaseClient';
import type { AiEvidenceFeedback } from '../lib/types';

export interface VerifyEvidenceResponse {
  result: AiEvidenceFeedback | null;
  error: string | null;
  code?: string;
}

/**
 * Calls the ephemeral Vercel serverless endpoint POST /api/verify-evidence.
 * Images are processed in memory and discarded immediately on the server.
 * Never claims Sarvam 105B (text-only) analyzes images.
 */
export async function requestEphemeralImageVerification(input: {
  goalId: string;
  goalTitle: string;
  verificationPrompt: string;
  imageBase64: string;
  mimeType: string;
}): Promise<VerifyEvidenceResponse> {
  const auth = getFirebaseAuth();
  if (!isFirebaseConfigured || !auth?.currentUser) {
    return {
      result: null,
      code: 'auth_required',
      error: 'Sign in under Settings → Account to run AI image checks. Evidence recorded for manual review.',
    };
  }

  try {
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch('/api/verify-evidence', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });

    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return {
        result: null,
        code: typeof data.code === 'string' ? data.code : 'upstream_error',
        error:
          typeof data.error === 'string'
            ? data.error
            : `Image verification unavailable (HTTP ${res.status}). Saved metadata for manual review.`,
      };
    }

    return {
      error: null,
      result: {
        outcome:
          data.outcome === 'supported' || data.outcome === 'rejected'
            ? data.outcome
            : 'inconclusive',
        confidence: typeof data.confidence === 'number' ? data.confidence : 0,
        feedback:
          typeof data.feedback === 'string'
            ? data.feedback
            : 'Image checked and discarded.',
        provider: typeof data.provider === 'string' ? data.provider : 'gemini-2.5-flash',
        checkedAt:
          typeof data.checkedAt === 'string' ? data.checkedAt : new Date().toISOString(),
        imageDiscarded: true,
      },
    };
  } catch {
    return {
      result: null,
      code: 'network_error',
      error: 'Could not reach /api/verify-evidence. Image discarded; record saved for manual review.',
    };
  }
}
