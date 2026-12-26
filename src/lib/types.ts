export type ExecutionStatus =
  | 'idle'
  | 'ready'
  | 'running'
  | 'paused'
  | 'completed';

export type GoalCategory =
  | 'study'
  | 'health'
  | 'fitness'
  | 'work'
  | 'reading'
  | 'personal'
  | 'other';

export type RecurrenceType = 'once' | 'daily' | 'weekly' | 'custom' | 'interval';

export type GoalPriority = 'low' | 'medium' | 'high';

export type VerificationMethod =
  | 'self'
  | 'timer'
  | 'camera'
  | 'upload'
  | 'ai_future';

/**
 * Separated accountability statuses matching the DOIT PWA specification.
 * Completion and verification are never conflated.
 */
export type AccountabilityStatus =
  | 'pending'
  | 'in_progress'
  | 'submitted'
  | 'awaiting_verification'
  | 'verified'
  | 'rejected'
  | 'missed'
  | 'self_confirmed';

export type CommitmentStatus = AccountabilityStatus;
export type EvidenceStatus = AccountabilityStatus;

export type EvidenceType =
  | 'self_confirmation'
  | 'focus_timer'
  | 'camera_photo'
  | 'uploaded_photo';

export type ThemeMode = 'dark' | 'light';

export type SupportedLocale =
  | 'en-IN'
  | 'hi-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'mr-IN'
  | 'bn-IN'
  | 'gu-IN';

export interface Goal {
  id: string;
  title: string;
  description: string;
  category: GoalCategory;
  startTime: string | null;
  endTime: string | null;
  deadline: string | null;
  durationMinutes: number;
  recurrence: RecurrenceType;
  recurrenceDays: number[];
  reminderIntervalMinutes: number | null;
  reminderEnabled: boolean;
  priority: GoalPriority;
  verificationMethod: VerificationMethod;
  verificationPrompt: string;
  paused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Commitment {
  id: string;
  goalId: string;
  date: string;
  scheduledStart: string;
  scheduledEnd: string;
  scheduledAtMs: number;
  dueAtMs: number;
  reminderAtMs: number | null;
  snoozedUntilMs: number | null;
  snoozeCount: number;
  title: string;
  description: string;
  category: GoalCategory;
  priority: GoalPriority;
  durationMinutes: number;
  verificationMethod: VerificationMethod;
  verificationPrompt: string;
  status: AccountabilityStatus;
  completedAt: string | null;
  focusElapsedMs: number;
  evidenceIds: string[];
  updatedAt: string;
}

export interface EvidenceMediaMeta {
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
  durationMs?: number;
}

export interface AiEvidenceFeedback {
  outcome: 'supported' | 'inconclusive' | 'rejected';
  confidence: number;
  feedback: string;
  provider: string;
  checkedAt: string;
  imageDiscarded: true;
}

export interface EvidenceRecord {
  id: string;
  commitmentId: string;
  goalId: string;
  goalTitle: string;
  type: EvidenceType;
  status: AccountabilityStatus;
  submittedAt: string;
  verifiedAt: string | null;
  note: string;
  /** Temporary indicator only — original images are NEVER saved to Firestore or Cloud Storage! */
  imageDiscarded: boolean;
  /** Optional structured feedback from ephemeral vision verification */
  aiFeedback: AiEvidenceFeedback | null;
  mediaMeta: EvidenceMediaMeta | null;
  reviewReason: string | null;
  reviewer: 'self' | 'policy_timer' | 'user_review' | 'ai_pending';
}

export interface ExecutionSession {
  status: ExecutionStatus;
  commitmentId: string | null;
  goalId: string | null;
  startedAt: number | null;
  accumulatedMs: number;
  targetDurationMs: number;
}

export interface DraftGoalInput {
  id: string;
  title: string;
  description: string;
  category: GoalCategory;
  startTime: string | null;
  endTime: string | null;
  deadline: string | null;
  durationMinutes: number;
  recurrence: RecurrenceType;
  recurrenceDays: number[];
  reminderIntervalMinutes: number | null;
  reminderEnabled: boolean;
  priority: GoalPriority;
  verificationMethod: VerificationMethod;
  verificationPrompt: string;
  clarification?: string | null;
}

export interface UserProfile {
  name: string;
}

export interface UserPreferences {
  dayStartTime: string;
  dayEndTime: string;
  defaultSnoozeMinutes: number;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  theme: ThemeMode;
  preferredLocale: SupportedLocale;
}

export interface DoitState {
  version: number;
  profile: UserProfile;
  preferences: UserPreferences;
  goals: Goal[];
  commitments: Commitment[];
  evidence: EvidenceRecord[];
  execution: ExecutionSession;
  updatedAt: number;
}
