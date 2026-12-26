import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import {
  createFocusTimerEvidence,
  createMediaEvidence,
  createSelfConfirmationEvidence,
  evaluateCommitmentStatuses,
  reviewEvidenceRecord,
} from '../lib/accountabilityEngine';
import { computeInsights } from '../lib/analytics';
import {
  createIdleSession,
  getElapsedMs,
  getOvertimeMs,
  getRemainingMs,
  getTimerFraction,
  pauseTimer,
  prepareSessionForCommitment,
  resetTimer,
  resumeTimer,
  startTimer,
} from '../lib/executionEngine';
import { getFirebaseAuth, getFirebaseDb, isFirebaseConfigured } from '../lib/firebaseClient';
import {
  buildCommitmentsForSingleGoal,
  buildDaySchedule,
  createGoalFromDraft,
  toLocalDateKey,
} from '../lib/goalPlanner';
import { playStepCompleteChime, playTimerCompleteChime } from '../lib/sound';
import { createEmptyState, getStorageAdapter } from '../lib/storage';
import {
  syncDeleteCommitment,
  syncDeleteGoal,
  syncProfileAndPreferences,
  syncUpsertCommitments,
  syncUpsertEvidence,
  syncUpsertGoal,
} from '../lib/storage/firebaseAdapter';
import { requestEphemeralImageVerification } from '../services/evidenceVerifier';
import {
  getNotificationPermission,
  getPushSupportState,
  showLocalFallbackNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  type PushSupportState,
} from '../lib/webPush';
import type {
  Commitment,
  DoitState,
  DraftGoalInput,
  EvidenceRecord,
  EvidenceType,
  Goal,
  UserPreferences,
  UserProfile,
} from '../lib/types';

export function useDoitStore() {
  const adapter = useMemo(() => getStorageAdapter(), []);
  const auth = useMemo(() => getFirebaseAuth(), []);
  const db = useMemo(() => getFirebaseDb(), []);
  const [state, setState] = useState<DoitState>(() => createEmptyState());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getNotificationPermission());
  const [pushSupport] = useState<PushSupportState>(() => getPushSupportState());

  const stateRef = useRef(state);
  const chimePlayedRef = useRef<string | null>(null);
  stateRef.current = state;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(state.preferences.theme);
  }, [state.preferences.theme]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const commit = useCallback(
    (updater: (prev: DoitState) => DoitState) => {
      setState((prev) => {
        const next: DoitState = {
          ...updater(prev),
          updatedAt: Date.now(),
        };
        stateRef.current = next;
        adapter.save(next).catch((err) => {
          setError(err instanceof Error ? err.message : 'Unable to save locally.');
        });
        return next;
      });
    },
    [adapter]
  );

  // Offline-first initial local load
  useEffect(() => {
    let active = true;
    adapter.load().then((initial) => {
      if (!active) return;
      const evaluated = {
        ...initial,
        commitments: evaluateCommitmentStatuses(initial.commitments, Date.now()),
      };
      stateRef.current = evaluated;
      setState(evaluated);
      setLoaded(true);
    });
    const unsub = adapter.subscribe((ext) => {
      if (ext.updatedAt > stateRef.current.updatedAt) {
        stateRef.current = ext;
        setState(ext);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [adapter]);

  // Firebase Auth listener
  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
    });
  }, [auth]);

  // Firestore real-time cross-device sync (only when signed in)
  useEffect(() => {
    if (!db || !authUser) return;
    const uid = authUser.uid;

    const unsubProfile = onSnapshot(doc(db, 'users', uid), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as {
        profile?: Partial<UserProfile>;
        preferences?: Partial<UserPreferences>;
      };
      commit((prev) => ({
        ...prev,
        profile: data.profile ? { ...prev.profile, ...data.profile } : prev.profile,
        preferences: data.preferences
          ? { ...prev.preferences, ...data.preferences }
          : prev.preferences,
      }));
    });

    const unsubGoals = onSnapshot(collection(db, 'users', uid, 'goals'), (snap) => {
      if (snap.empty) return;
      const goals = snap.docs.map((d) => d.data() as Goal);
      commit((prev) => ({ ...prev, goals }));
    });

    const unsubCommitments = onSnapshot(collection(db, 'users', uid, 'commitments'), (snap) => {
      if (snap.empty) return;
      const commitments = evaluateCommitmentStatuses(
        snap.docs.map((d) => d.data() as Commitment),
        Date.now()
      );
      commit((prev) => ({ ...prev, commitments }));
    });

    const unsubEvidence = onSnapshot(collection(db, 'users', uid, 'evidence'), (snap) => {
      if (snap.empty) return;
      const remoteEv = snap.docs.map((d) => ({
        ...(d.data() as EvidenceRecord),
        imageDiscarded: true,
        aiFeedback: (d.data() as EvidenceRecord).aiFeedback ?? null,
      }));
      commit((prev) => ({ ...prev, evidence: remoteEv }));
    });

    return () => {
      unsubProfile();
      unsubGoals();
      unsubCommitments();
      unsubEvidence();
    };
  }, [db, authUser, commit]);

  // Periodic overdue status evaluation
  useEffect(() => {
    if (!loaded) return;
    const id = window.setInterval(() => {
      const evaluated = evaluateCommitmentStatuses(stateRef.current.commitments, Date.now());
      if (evaluated !== stateRef.current.commitments) {
        commit((prev) => ({ ...prev, commitments: evaluated }));
      }
    }, 30000);
    return () => window.clearInterval(id);
  }, [loaded, commit]);

  // High-frequency wall-clock tick while timer is running
  useEffect(() => {
    if (state.execution.status !== 'running') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [state.execution.status]);

  const elapsedMs = getElapsedMs(state.execution, now);
  const remainingMs = getRemainingMs(state.execution, now);
  const overtimeMs = getOvertimeMs(state.execution, now);
  const timerFraction = getTimerFraction(state.execution, now);

  useEffect(() => {
    if (
      state.execution.status === 'running' &&
      state.execution.targetDurationMs > 0 &&
      remainingMs === 0 &&
      state.preferences.soundEnabled
    ) {
      const key = `${state.execution.commitmentId}`;
      if (chimePlayedRef.current !== key) {
        chimePlayedRef.current = key;
        playTimerCompleteChime();
      }
    }
  }, [
    state.execution.status,
    state.execution.commitmentId,
    state.execution.targetDurationMs,
    remainingMs,
    state.preferences.soundEnabled,
  ]);

  const todayKey = toLocalDateKey(new Date(now));
  const todayCommitments = useMemo(
    () =>
      state.commitments
        .filter((c) => c.date === todayKey)
        .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs),
    [state.commitments, todayKey]
  );

  const insights = useMemo(
    () =>
      computeInsights(
        state.commitments,
        state.evidence,
        state.execution.status === 'running' || state.execution.status === 'paused' ? elapsedMs : 0
      ),
    [state.commitments, state.evidence, state.execution.status, elapsedMs]
  );

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  }, []);

  // Goal & Schedule Actions
  const commitDraftGoalsToDay = useCallback(
    (drafts: DraftGoalInput[]) => {
      const newGoals = drafts.map(createGoalFromDraft);
      const { created, conflicts } = buildDaySchedule(
        newGoals,
        toLocalDateKey(),
        stateRef.current.preferences.dayStartTime,
        stateRef.current.preferences.dayEndTime,
        stateRef.current.commitments
      );

      commit((prev) => ({
        ...prev,
        goals: [...newGoals, ...prev.goals],
        commitments: [...prev.commitments, ...created].sort(
          (a, b) => a.scheduledAtMs - b.scheduledAtMs
        ),
      }));

      if (authUser) {
        for (const g of newGoals) void syncUpsertGoal(authUser.uid, g);
        void syncUpsertCommitments(authUser.uid, created, true);
      }

      return { createdCount: created.length, conflicts };
    },
    [commit, authUser]
  );

  const addGoal = useCallback(
    (draft: DraftGoalInput, scheduleToday = true) => {
      const goal = createGoalFromDraft(draft);
      const addedCommitments = scheduleToday
        ? buildCommitmentsForSingleGoal(
            goal,
            toLocalDateKey(),
            stateRef.current.preferences.dayStartTime,
            stateRef.current.preferences.dayEndTime,
            stateRef.current.commitments
          )
        : [];

      commit((prev) => ({
        ...prev,
        goals: [goal, ...prev.goals],
        commitments: [...prev.commitments, ...addedCommitments].sort(
          (a, b) => a.scheduledAtMs - b.scheduledAtMs
        ),
      }));

      if (authUser) {
        void syncUpsertGoal(authUser.uid, goal);
        void syncUpsertCommitments(authUser.uid, addedCommitments, true);
      }
      return goal;
    },
    [commit, authUser]
  );

  const updateGoal = useCallback(
    (goalId: string, patch: Partial<Omit<Goal, 'id' | 'createdAt'>>) => {
      let updatedGoal: Goal | null = null;
      commit((prev) => {
        const nowIso = new Date().toISOString();
        const nextGoals = prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          updatedGoal = { ...g, ...patch, updatedAt: nowIso };
          return updatedGoal;
        });
        const nextCommitments = prev.commitments.map((c) => {
          if (c.goalId !== goalId || c.status === 'verified' || c.status === 'self_confirmed') return c;
          return {
            ...c,
            title: patch.title ?? c.title,
            description: patch.description ?? c.description,
            category: patch.category ?? c.category,
            priority: patch.priority ?? c.priority,
            durationMinutes: patch.durationMinutes ?? c.durationMinutes,
            verificationMethod: patch.verificationMethod ?? c.verificationMethod,
            verificationPrompt: patch.verificationPrompt ?? c.verificationPrompt,
            updatedAt: nowIso,
          };
        });
        return { ...prev, goals: nextGoals, commitments: nextCommitments };
      });
      if (authUser && updatedGoal) void syncUpsertGoal(authUser.uid, updatedGoal);
    },
    [commit, authUser]
  );

  const toggleGoalPaused = useCallback(
    (goalId: string) => {
      let updatedGoal: Goal | null = null;
      commit((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          updatedGoal = { ...g, paused: !g.paused, updatedAt: new Date().toISOString() };
          return updatedGoal;
        }),
      }));
      if (authUser && updatedGoal) void syncUpsertGoal(authUser.uid, updatedGoal);
    },
    [commit, authUser]
  );

  const deleteGoal = useCallback(
    (goalId: string) => {
      commit((prev) => ({
        ...prev,
        goals: prev.goals.filter((g) => g.id !== goalId),
        commitments: prev.commitments.filter((c) => c.goalId !== goalId),
        execution: prev.execution.goalId === goalId ? createIdleSession() : prev.execution,
      }));
      if (authUser) void syncDeleteGoal(authUser.uid, goalId);
    },
    [commit, authUser]
  );

  const scheduleRemainingGoalsForToday = useCallback(() => {
    const { created, conflicts } = buildDaySchedule(
      stateRef.current.goals,
      toLocalDateKey(),
      stateRef.current.preferences.dayStartTime,
      stateRef.current.preferences.dayEndTime,
      stateRef.current.commitments
    );
    if (created.length > 0) {
      commit((prev) => ({
        ...prev,
        commitments: [...prev.commitments, ...created].sort(
          (a, b) => a.scheduledAtMs - b.scheduledAtMs
        ),
      }));
      if (authUser) void syncUpsertCommitments(authUser.uid, created, true);
    }
    return { createdCount: created.length, conflicts };
  }, [commit, authUser]);

  const rescheduleCommitment = useCallback(
    (commitmentId: string, newStartHHMM: string) => {
      let updated: Commitment | null = null;
      commit((prev) => ({
        ...prev,
        commitments: prev.commitments
          .map((c) => {
            if (c.id !== commitmentId) return c;
            const [y, mo, d] = c.date.split('-').map(Number);
            const [h, mi] = newStartHHMM.split(':').map(Number);
            const scheduledAtMs = new Date(y, (mo || 1) - 1, d || 1, h || 0, mi || 0).getTime();
            const dueAtMs = scheduledAtMs + Math.max(1, c.durationMinutes) * 60 * 1000;
            const endDate = new Date(dueAtMs);
            const scheduledEnd = `${String(endDate.getHours()).padStart(2, '0')}:${String(endDate.getMinutes()).padStart(2, '0')}`;
            updated = {
              ...c,
              scheduledStart: newStartHHMM,
              scheduledEnd,
              scheduledAtMs,
              dueAtMs,
              reminderAtMs: scheduledAtMs,
              snoozedUntilMs: null,
              status: 'pending',
              updatedAt: new Date().toISOString(),
            };
            return updated;
          })
          .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs),
      }));
      if (authUser && updated) void syncUpsertCommitments(authUser.uid, [updated], true);
      showToast('Commitment rescheduled.');
    },
    [commit, authUser, showToast]
  );

  const snoozeCommitment = useCallback(
    (commitmentId: string, minutes?: number) => {
      const mins = minutes ?? stateRef.current.preferences.defaultSnoozeMinutes;
      const snoozedUntilMs = Date.now() + mins * 60 * 1000;
      let updated: Commitment | null = null;
      commit((prev) => ({
        ...prev,
        commitments: prev.commitments.map((c) => {
          if (c.id !== commitmentId) return c;
          updated = {
            ...c,
            snoozedUntilMs,
            reminderAtMs: snoozedUntilMs,
            snoozeCount: c.snoozeCount + 1,
            status: c.status === 'missed' ? 'pending' : c.status,
            updatedAt: new Date().toISOString(),
          };
          return updated;
        }),
      }));
      if (authUser && updated) void syncUpsertCommitments(authUser.uid, [updated], true);
      showToast(`Snoozed for ${mins} minutes.`);
    },
    [commit, authUser, showToast]
  );

  const deleteCommitment = useCallback(
    (commitmentId: string) => {
      commit((prev) => ({
        ...prev,
        commitments: prev.commitments.filter((c) => c.id !== commitmentId),
        execution: prev.execution.commitmentId === commitmentId ? createIdleSession() : prev.execution,
      }));
      if (authUser) void syncDeleteCommitment(authUser.uid, commitmentId);
    },
    [commit, authUser]
  );

  // Focus timer execution
  const startCommitmentFocus = useCallback(
    (commitmentId: string) => {
      const currentNow = Date.now();
      chimePlayedRef.current = null;
      setNow(currentNow);
      commit((prev) => {
        const c = prev.commitments.find((x) => x.id === commitmentId);
        if (!c) return prev;
        const alreadySame = prev.execution.commitmentId === commitmentId;
        const nextExec = alreadySame
          ? prev.execution.status === 'running'
            ? prev.execution
            : resumeTimer(prev.execution, currentNow)
          : startTimer(
              prepareSessionForCommitment(c.id, c.goalId, c.durationMinutes, c.focusElapsedMs),
              currentNow
            );
        return {
          ...prev,
          execution: nextExec,
          commitments: prev.commitments.map((item) =>
            item.id === commitmentId && item.status !== 'verified' && item.status !== 'self_confirmed'
              ? { ...item, status: 'in_progress', updatedAt: new Date(currentNow).toISOString() }
              : item
          ),
        };
      });
    },
    [commit]
  );

  const pauseCommitmentFocus = useCallback(() => {
    const currentNow = Date.now();
    setNow(currentNow);
    commit((prev) => {
      const paused = pauseTimer(prev.execution, currentNow);
      return {
        ...prev,
        execution: paused,
        commitments: prev.commitments.map((c) =>
          c.id === paused.commitmentId ? { ...c, focusElapsedMs: paused.accumulatedMs } : c
        ),
      };
    });
  }, [commit]);

  const resetCommitmentFocus = useCallback(
    (commitmentId: string) => {
      chimePlayedRef.current = null;
      commit((prev) => ({
        ...prev,
        execution: prev.execution.commitmentId === commitmentId ? resetTimer(prev.execution) : prev.execution,
        commitments: prev.commitments.map((c) =>
          c.id === commitmentId ? { ...c, focusElapsedMs: 0 } : c
        ),
      }));
    },
    [commit]
  );

  // Evidence submissions
  const submitSelfConfirmation = useCallback(
    (commitmentId: string, note: string) => {
      if (stateRef.current.preferences.soundEnabled) playStepCompleteChime();
      let createdEv: EvidenceRecord | null = null;
      let updatedC: Commitment | null = null;
      commit((prev) => {
        const c = prev.commitments.find((x) => x.id === commitmentId);
        if (!c) return prev;
        const res = createSelfConfirmationEvidence(c, note);
        createdEv = res.evidence;
        updatedC = res.updatedCommitment;
        return {
          ...prev,
          evidence: [res.evidence, ...prev.evidence],
          commitments: prev.commitments.map((x) => (x.id === commitmentId ? res.updatedCommitment : x)),
          execution: prev.execution.commitmentId === commitmentId ? createIdleSession() : prev.execution,
        };
      });
      if (authUser && createdEv && updatedC) {
        void syncUpsertEvidence(authUser.uid, createdEv);
        void syncUpsertCommitments(authUser.uid, [updatedC]);
      }
      showToast('Self-confirmation recorded.');
    },
    [commit, authUser, showToast]
  );

  const submitFocusTimerProof = useCallback(
    (commitmentId: string, note: string) => {
      const currentNow = Date.now();
      if (stateRef.current.preferences.soundEnabled) playStepCompleteChime();
      let createdEv: EvidenceRecord | null = null;
      let updatedC: Commitment | null = null;
      commit((prev) => {
        const c = prev.commitments.find((x) => x.id === commitmentId);
        if (!c) return prev;
        const realElapsed =
          prev.execution.commitmentId === commitmentId
            ? getElapsedMs(prev.execution, currentNow)
            : c.focusElapsedMs;
        const res = createFocusTimerEvidence(c, realElapsed, note);
        createdEv = res.evidence;
        updatedC = res.updatedCommitment;
        return {
          ...prev,
          evidence: [res.evidence, ...prev.evidence],
          commitments: prev.commitments.map((x) => (x.id === commitmentId ? res.updatedCommitment : x)),
          execution: prev.execution.commitmentId === commitmentId ? createIdleSession() : prev.execution,
        };
      });
      if (authUser && createdEv && updatedC) {
        void syncUpsertEvidence(authUser.uid, createdEv);
        void syncUpsertCommitments(authUser.uid, [updatedC]);
      }
      showToast(
        (createdEv as EvidenceRecord | null)?.status === 'verified'
          ? 'Session verified!'
          : 'Submitted early — awaiting verification.'
      );
    },
    [commit, authUser, showToast]
  );

  const submitMediaProof = useCallback(
    async (
      commitmentId: string,
      type: Extract<EvidenceType, 'camera_photo' | 'uploaded_photo'>,
      imageBase64: string,
      note: string,
      meta: { name?: string; mimeType?: string; sizeBytes?: number } | null = null
    ) => {
      if (stateRef.current.preferences.soundEnabled) playStepCompleteChime();
      const target = stateRef.current.commitments.find((x) => x.id === commitmentId);
      if (!target) return;

      let aiFeedback = null;
      if (isOnline && authUser) {
        const check = await requestEphemeralImageVerification({
          goalId: target.goalId,
          goalTitle: target.title,
          verificationPrompt: target.verificationPrompt,
          imageBase64,
          mimeType: meta?.mimeType ?? 'image/jpeg',
        });
        if (check.result) {
          aiFeedback = check.result;
        } else if (check.error) {
          setError(check.error);
        }
      }

      // Image bytes are discarded here — ONLY concise feedback & metadata are persisted!
      const res = createMediaEvidence(target, type, note, aiFeedback, meta);
      commit((prev) => ({
        ...prev,
        evidence: [res.evidence, ...prev.evidence],
        commitments: prev.commitments.map((x) => (x.id === commitmentId ? res.updatedCommitment : x)),
        execution: prev.execution.commitmentId === commitmentId ? createIdleSession() : prev.execution,
      }));
      if (authUser) {
        void syncUpsertEvidence(authUser.uid, res.evidence);
        void syncUpsertCommitments(authUser.uid, [res.updatedCommitment]);
      }
      showToast(
        aiFeedback
          ? `Image checked & discarded (${aiFeedback.outcome}) — review status saved.`
          : 'Image discarded — awaiting manual verification.'
      );
    },
    [commit, authUser, isOnline, showToast]
  );

  const reviewEvidence = useCallback(
    (evidenceId: string, decision: 'verified' | 'rejected', reason: string) => {
      let updatedEv: EvidenceRecord | null = null;
      let updatedC: Commitment | null = null;
      commit((prev) => {
        const ev = prev.evidence.find((x) => x.id === evidenceId);
        if (!ev) return prev;
        const c = prev.commitments.find((x) => x.id === ev.commitmentId);
        if (!c) return prev;
        const res = reviewEvidenceRecord(ev, c, decision, reason);
        updatedEv = res.updatedEvidence;
        updatedC = res.updatedCommitment;
        return {
          ...prev,
          evidence: prev.evidence.map((x) => (x.id === evidenceId ? res.updatedEvidence : x)),
          commitments: prev.commitments.map((x) => (x.id === c.id ? res.updatedCommitment : x)),
        };
      });
      if (authUser && updatedEv && updatedC) {
        void syncUpsertEvidence(authUser.uid, updatedEv);
        void syncUpsertCommitments(authUser.uid, [updatedC]);
      }
      showToast(decision === 'verified' ? 'Evidence verified.' : 'Evidence rejected.');
    },
    [commit, authUser, showToast]
  );

  // Profile, preferences & Firebase Auth
  const updateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      commit((prev) => {
        const nextProfile = { ...prev.profile, ...patch };
        if (authUser) void syncProfileAndPreferences(authUser.uid, nextProfile, prev.preferences);
        return { ...prev, profile: nextProfile };
      });
    },
    [commit, authUser]
  );

  const updatePreferences = useCallback(
    (patch: Partial<UserPreferences>) => {
      commit((prev) => {
        const nextPrefs = { ...prev.preferences, ...patch };
        if (authUser) void syncProfileAndPreferences(authUser.uid, prev.profile, nextPrefs);
        return { ...prev, preferences: nextPrefs };
      });
    },
    [commit, authUser]
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!auth) return { error: 'Firebase is not configured in .env.local yet.' };
      try {
        await signInWithEmailAndPassword(auth, email, password);
        return { error: null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Sign in failed.' };
      }
    },
    [auth]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!auth) return { error: 'Firebase is not configured in .env.local yet.' };
      try {
        await createUserWithEmailAndPassword(auth, email, password);
        return { error: null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Sign up failed.' };
      }
    },
    [auth]
  );

  const signOut = useCallback(async () => {
    if (!auth) return;
    await unsubscribeFromWebPush(authUser?.uid);
    await firebaseSignOut(auth);
    setAuthUser(null);
    setPushSubscribed(false);
  }, [auth, authUser]);

  const enableWebPush = useCallback(async () => {
    const res = await subscribeToWebPush(authUser?.uid ?? '');
    setNotificationPermission(getNotificationPermission());
    setPushSubscribed(res.ok);
    setPushMessage(res.message);
    return res;
  }, [authUser]);

  const sendTestNotification = useCallback(async () => {
    const ok = await showLocalFallbackNotification(
      'DOIT — Test Reminder',
      'Make promises. Keep them. Notifications are active on this device.'
    );
    setPushMessage(
      ok ? 'Test notification sent!' : 'Notifications are blocked or unsupported in this browser.'
    );
    return ok;
  }, []);

  const clearAllData = useCallback(() => {
    commit(() => createEmptyState());
    showToast('Local data cleared.');
  }, [commit, showToast]);

  return {
    loaded,
    state,
    profile: state.profile,
    preferences: state.preferences,
    goals: state.goals,
    commitments: state.commitments,
    todayCommitments,
    evidence: state.evidence,
    execution: state.execution,
    insights,
    isOnline,
    error,
    notice,
    dismissError: () => setError(null),
    // Firebase & Auth
    firebaseConfigured: isFirebaseConfigured,
    authUser,
    signInWithEmail,
    signUpWithEmail,
    signOut,
    // FCM Push
    pushSupport,
    pushSubscribed,
    pushMessage,
    notificationPermission,
    enableWebPush,
    sendTestNotification,
    // Timer
    elapsedMs,
    remainingMs,
    overtimeMs,
    timerFraction,
    // Actions
    commitDraftGoalsToDay,
    addGoal,
    updateGoal,
    toggleGoalPaused,
    deleteGoal,
    scheduleRemainingGoalsForToday,
    rescheduleCommitment,
    snoozeCommitment,
    deleteCommitment,
    startCommitmentFocus,
    pauseCommitmentFocus,
    resetCommitmentFocus,
    submitSelfConfirmation,
    submitFocusTimerProof,
    submitMediaProof,
    reviewEvidence,
    updateProfile,
    updatePreferences,
    clearAllData,
  };
}
