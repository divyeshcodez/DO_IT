import type {
  AccountabilityStatus,
  AiEvidenceFeedback,
  Commitment,
  EvidenceRecord,
  EvidenceType,
} from './types';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isCompletedStatus(status: AccountabilityStatus): boolean {
  return status === 'verified' || status === 'self_confirmed';
}

export function isPendingReviewStatus(status: AccountabilityStatus): boolean {
  return status === 'submitted' || status === 'awaiting_verification';
}

/**
 * Evaluates overdue commitments without overriding verified, self_confirmed,
 * awaiting_verification, submitted, rejected, or in_progress states.
 */
export function evaluateCommitmentStatuses(
  commitments: Commitment[],
  nowMs: number = Date.now()
): Commitment[] {
  let changed = false;
  const next = commitments.map((c) => {
    if (
      isCompletedStatus(c.status) ||
      isPendingReviewStatus(c.status) ||
      c.status === 'in_progress' ||
      c.status === 'rejected'
    ) {
      return c;
    }

    const effectiveTime = c.snoozedUntilMs ?? c.scheduledAtMs;
    const graceMs = Math.max(15, Math.round(c.durationMinutes * 0.5)) * 60 * 1000;
    const expireAt = Math.max(c.dueAtMs, effectiveTime) + graceMs;

    const desired: AccountabilityStatus = nowMs > expireAt ? 'missed' : 'pending';
    if (desired !== c.status) {
      changed = true;
      return { ...c, status: desired };
    }
    return c;
  });

  return changed ? next : commitments;
}

export function createSelfConfirmationEvidence(
  commitment: Commitment,
  note: string,
  nowIso: string = new Date().toISOString()
): { evidence: EvidenceRecord; updatedCommitment: Commitment } {
  const evidence: EvidenceRecord = {
    id: makeId('ev'),
    commitmentId: commitment.id,
    goalId: commitment.goalId,
    goalTitle: commitment.title,
    type: 'self_confirmation',
    status: 'self_confirmed',
    submittedAt: nowIso,
    verifiedAt: nowIso,
    note: note.trim() || 'Self-confirmed by user.',
    imageDiscarded: true,
    aiFeedback: null,
    mediaMeta: null,
    reviewReason: 'Honest self-confirmation recorded (no external proof required).',
    reviewer: 'self',
  };

  return {
    evidence,
    updatedCommitment: {
      ...commitment,
      status: 'self_confirmed',
      completedAt: nowIso,
      evidenceIds: [evidence.id, ...commitment.evidenceIds],
      updatedAt: nowIso,
    },
  };
}

export function createFocusTimerEvidence(
  commitment: Commitment,
  elapsedMs: number,
  note: string,
  nowIso: string = new Date().toISOString()
): { evidence: EvidenceRecord; updatedCommitment: Commitment } {
  const targetMs = Math.max(1, commitment.durationMinutes) * 60 * 1000;
  const meetsPolicy = elapsedMs >= targetMs * 0.9;

  const status: AccountabilityStatus = meetsPolicy ? 'verified' : 'awaiting_verification';

  const evidence: EvidenceRecord = {
    id: makeId('ev'),
    commitmentId: commitment.id,
    goalId: commitment.goalId,
    goalTitle: commitment.title,
    type: 'focus_timer',
    status,
    submittedAt: nowIso,
    verifiedAt: meetsPolicy ? nowIso : null,
    note:
      note.trim() ||
      (meetsPolicy
        ? 'Completed committed focus duration.'
        : `Submitted early (${Math.round(elapsedMs / 60000)}m of ${commitment.durationMinutes}m).`),
    imageDiscarded: true,
    aiFeedback: null,
    mediaMeta: { durationMs: elapsedMs },
    reviewReason: meetsPolicy
      ? 'Satisfied wall-clock focus timer policy (>= 90% of committed duration).'
      : 'Elapsed focus time is below target — awaiting manual review.',
    reviewer: meetsPolicy ? 'policy_timer' : 'user_review',
  };

  return {
    evidence,
    updatedCommitment: {
      ...commitment,
      status,
      focusElapsedMs: elapsedMs,
      completedAt: meetsPolicy ? nowIso : commitment.completedAt,
      evidenceIds: [evidence.id, ...commitment.evidenceIds],
      updatedAt: nowIso,
    },
  };
}

/**
 * Photo/camera evidence NEVER auto-verifies completion on submission.
 * Images are processed ephemerally and discarded — NEVER saved in Firestore or Cloud Storage.
 */
export function createMediaEvidence(
  commitment: Commitment,
  type: Extract<EvidenceType, 'camera_photo' | 'uploaded_photo'>,
  note: string,
  aiFeedback: AiEvidenceFeedback | null = null,
  meta: { name?: string; mimeType?: string; sizeBytes?: number } | null = null,
  nowIso: string = new Date().toISOString()
): { evidence: EvidenceRecord; updatedCommitment: Commitment } {
  const status: AccountabilityStatus =
    aiFeedback?.outcome === 'rejected' ? 'rejected' : 'awaiting_verification';

  const evidence: EvidenceRecord = {
    id: makeId('ev'),
    commitmentId: commitment.id,
    goalId: commitment.goalId,
    goalTitle: commitment.title,
    type,
    status,
    submittedAt: nowIso,
    verifiedAt: null,
    note: note.trim(),
    imageDiscarded: true,
    aiFeedback,
    mediaMeta: meta,
    reviewReason: aiFeedback
      ? aiFeedback.feedback
      : 'Original image discarded (zero permanent storage). Awaiting manual verification.',
    reviewer: aiFeedback ? 'ai_pending' : 'user_review',
  };

  return {
    evidence,
    updatedCommitment: {
      ...commitment,
      status,
      evidenceIds: [evidence.id, ...commitment.evidenceIds],
      updatedAt: nowIso,
    },
  };
}

export function reviewEvidenceRecord(
  evidence: EvidenceRecord,
  commitment: Commitment,
  decision: 'verified' | 'rejected',
  reason: string,
  nowIso: string = new Date().toISOString()
): { updatedEvidence: EvidenceRecord; updatedCommitment: Commitment } {
  const cleanReason =
    reason.trim() ||
    (decision === 'verified'
      ? 'Reviewed and verified against the commitment policy.'
      : 'Evidence did not satisfy the goal requirement.');

  const updatedEvidence: EvidenceRecord = {
    ...evidence,
    status: decision,
    verifiedAt: nowIso,
    reviewReason: cleanReason,
    reviewer: 'user_review',
  };

  const updatedCommitment: Commitment = {
    ...commitment,
    status: decision,
    completedAt: decision === 'verified' ? nowIso : null,
    updatedAt: nowIso,
  };

  return { updatedEvidence, updatedCommitment };
}

export function verificationLabel(method: Commitment['verificationMethod']): string {
  switch (method) {
    case 'self':
      return 'Self-confirm';
    case 'timer':
      return 'Focus timer';
    case 'camera':
      return 'Camera proof';
    case 'upload':
      return 'Photo upload';
    case 'ai_future':
      return 'AI proof (soon)';
  }
}

export function statusLabel(status: AccountabilityStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'in_progress':
      return 'In progress';
    case 'submitted':
      return 'Submitted';
    case 'awaiting_verification':
      return 'Awaiting verification';
    case 'verified':
      return 'Verified';
    case 'rejected':
      return 'Rejected';
    case 'missed':
      return 'Missed';
    case 'self_confirmed':
      return 'Self-confirmed';
  }
}
