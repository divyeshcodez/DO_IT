import {
  deleteDoc,
  doc,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { getFirebaseDb, isFirebaseConfigured } from '../firebaseClient';
import type { Commitment, EvidenceRecord, Goal, UserPreferences, UserProfile } from '../types';

/**
 * Firebase Spark Free-Tier Firestore Adapter
 * - Persists user profile, preferences, streaks, goals, commitments, and evidence VERIFICATION RESULTS.
 * - NEVER stores Base64 images or uses Firebase Cloud Storage (keeps project on Spark $0 plan).
 */

export function getFirebaseStatus() {
  return {
    configured: isFirebaseConfigured,
    reason: isFirebaseConfigured
      ? 'Firebase Auth & Cloud Firestore active (Spark free tier — zero Cloud Storage). Images are verified ephemerally and discarded.'
      : 'Add VITE_FIREBASE_* variables to .env.local to enable Auth & Firestore sync (no Cloud Storage required).',
  };
}

export async function syncUpsertGoal(userId: string, goal: Goal): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  await setDoc(doc(db, 'users', userId, 'goals', goal.id), goal, { merge: true });
}

export async function syncDeleteGoal(userId: string, goalId: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  await deleteDoc(doc(db, 'users', userId, 'goals', goalId));
}

export async function syncUpsertCommitments(
  userId: string,
  commitments: Commitment[],
  scheduleReminderJobs = false
): Promise<void> {
  const db = getFirebaseDb();
  if (!db || commitments.length === 0) return;

  const batch = writeBatch(db);
  for (const c of commitments) {
    batch.set(doc(db, 'users', userId, 'commitments', c.id), c, { merge: true });
    if (scheduleReminderJobs && c.reminderAtMs && c.reminderAtMs > Date.now() && c.status === 'pending') {
      batch.set(
        doc(db, 'users', userId, 'reminderJobs', `job_${c.id}`),
        {
          userId,
          commitmentId: c.id,
          title: `DOIT — ${c.title}`,
          body: "You committed to this. Let's get it done.",
          sendAtMs: c.snoozedUntilMs ?? c.reminderAtMs,
          status: 'scheduled',
          attempts: 0,
        },
        { merge: true }
      );
    }
  }
  await batch.commit();
}

export async function syncDeleteCommitment(userId: string, commitmentId: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', userId, 'commitments', commitmentId));
  batch.delete(doc(db, 'users', userId, 'reminderJobs', `job_${commitmentId}`));
  await batch.commit();
}

export async function syncUpsertEvidence(userId: string, ev: EvidenceRecord): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  // Strictly metadata only — ZERO image bytes or Base64 data URLs ever written to Firestore!
  const safeRecord = {
    id: ev.id,
    commitmentId: ev.commitmentId,
    goalId: ev.goalId,
    goalTitle: ev.goalTitle,
    type: ev.type,
    status: ev.status,
    submittedAt: ev.submittedAt,
    verifiedAt: ev.verifiedAt,
    note: ev.note,
    imageDiscarded: ev.imageDiscarded,
    aiFeedback: ev.aiFeedback,
    mediaMeta: ev.mediaMeta,
    reviewReason: ev.reviewReason,
    reviewer: ev.reviewer,
  };
  await setDoc(doc(db, 'users', userId, 'evidence', ev.id), safeRecord, { merge: true });
}

export async function syncProfileAndPreferences(
  userId: string,
  profile: UserProfile,
  preferences: UserPreferences,
  streakDays?: number
): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  await setDoc(
    doc(db, 'users', userId),
    {
      profile,
      preferences,
      ...(typeof streakDays === 'number' ? { streakDays } : {}),
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}
