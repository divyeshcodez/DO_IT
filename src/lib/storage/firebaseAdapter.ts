import {
  deleteDoc,
  doc,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { getFirebaseDb, getFirebaseStorage, isFirebaseConfigured } from '../firebaseClient';
import type { Commitment, EvidenceRecord, Goal, UserPreferences, UserProfile } from '../types';

export function getFirebaseStatus() {
  return {
    configured: isFirebaseConfigured,
    reason: isFirebaseConfigured
      ? 'Firebase client configured. Sign in to enable Firestore sync, Cloud Storage evidence uploads, FCM reminders, and Sarvam AI planning.'
      : 'Add your Firebase web config variables (VITE_FIREBASE_*) to .env.local to enable Auth, Firestore sync, Cloud Storage, FCM, and Sarvam AI.',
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
  // Store lightweight metadata in Firestore (never multi-MB base64 blobs)
  const { mediaDataUrl: _omitLocalPreview, ...remoteDoc } = ev;
  await setDoc(doc(db, 'users', userId, 'evidence', ev.id), remoteDoc, { merge: true });
}

export async function uploadEvidenceBlob(
  userId: string,
  evidenceId: string,
  dataUrl: string,
  mimeType = 'image/jpeg'
): Promise<{ path: string | null; error: string | null }> {
  const storage = getFirebaseStorage();
  if (!storage) return { path: null, error: null };

  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
    const path = `evidence/${userId}/${evidenceId}.${ext}`;
    const objectRef = ref(storage, path);
    await uploadBytes(objectRef, blob, { contentType: mimeType });
    return { path, error: null };
  } catch (err) {
    return {
      path: null,
      error: err instanceof Error ? err.message : 'Failed uploading evidence image to Cloud Storage.',
    };
  }
}

export async function syncProfileAndPreferences(
  userId: string,
  profile: UserProfile,
  preferences: UserPreferences
): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  await setDoc(
    doc(db, 'users', userId),
    {
      profile,
      preferences,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}
