import { useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  Download,
  Settings,
  ShieldCheck,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import { CommitmentDetailDrawer } from './components/commitments/CommitmentDetailDrawer';
import { GoalEditorModal } from './components/goals/GoalEditorModal';
import { InstallBanner } from './components/pwa/InstallBanner';
import { UpdateToast } from './components/pwa/UpdateToast';
import { Logo } from './components/ui/Logo';
import { useDoitStore } from './hooks/useDoitStore';
import { usePwaInstall } from './hooks/usePwaInstall';
import { isPendingReviewStatus } from './lib/accountabilityEngine';
import { formatClock } from './lib/executionEngine';
import type { DraftGoalInput, Goal } from './lib/types';
import { AccountabilityPage } from './pages/AccountabilityPage';
import { InsightsPage } from './pages/InsightsPage';
import { MyGoalsPage } from './pages/MyGoalsPage';
import { SchedulePage } from './pages/SchedulePage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';

type Tab = 'today' | 'schedule' | 'goals' | 'accountability' | 'insights' | 'settings';

const DESKTOP_NAV: Array<{ id: Tab; label: string; icon: typeof CalendarDays }> = [
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'accountability', label: 'Accountability', icon: ShieldCheck },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_NAV: Array<{ id: Tab; label: string; icon: typeof CalendarDays }> = [
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'accountability', label: 'Proof', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function App() {
  const store = useDoitStore();
  const pwa = usePwaInstall();
  const [tab, setTab] = useState<Tab>('today');
  const [selectedCommitmentId, setSelectedCommitmentId] = useState<string | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);
  const [goalModal, setGoalModal] = useState<{ open: boolean; editing: Goal | null }>({
    open: false,
    editing: null,
  });

  // Handle deep-link from Web Push notification clicks (?commitment=<id>)
  useEffect(() => {
    if (!store.loaded) return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get('commitment');
    if (id && store.commitments.some((c) => c.id === id)) {
      setSelectedCommitmentId(id);
      params.delete('commitment');
      params.delete('action');
      const search = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
    }
  }, [store.loaded, store.commitments]);

  // Listen to Service Worker push click messages while app is open
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'DOIT_NOTIFICATION_OPEN' && event.data?.commitmentId) {
        setSelectedCommitmentId(String(event.data.commitmentId));
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, []);

  if (!store.loaded) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center">
        <Logo />
      </div>
    );
  }

  const awaitingCount = store.evidence.filter((e) => isPendingReviewStatus(e.status)).length;
  const scheduledGoalIdsToday = new Set(store.todayCommitments.map((c) => c.goalId));
  const hasUnscheduledGoals = store.goals.some(
    (g) => !g.paused && !scheduledGoalIdsToday.has(g.id)
  );
  const selectedCommitment = selectedCommitmentId
    ? store.commitments.find((c) => c.id === selectedCommitmentId) ?? null
    : null;
  const activeTimerCommitment =
    store.execution.commitmentId &&
    (store.execution.status === 'running' || store.execution.status === 'paused')
      ? store.commitments.find((c) => c.id === store.execution.commitmentId) ?? null
      : null;

  const handleSaveGoal = (draft: DraftGoalInput) => {
    if (goalModal.editing) {
      store.updateGoal(goalModal.editing.id, {
        title: draft.title,
        description: draft.description,
        category: draft.category,
        startTime: draft.startTime,
        endTime: draft.endTime,
        deadline: draft.deadline,
        durationMinutes: draft.durationMinutes,
        recurrence: draft.recurrence,
        recurrenceDays: draft.recurrenceDays,
        reminderIntervalMinutes: draft.reminderIntervalMinutes,
        reminderEnabled: draft.reminderEnabled,
        priority: draft.priority,
        verificationMethod: draft.verificationMethod,
        verificationPrompt: draft.verificationPrompt,
      });
    } else {
      store.addGoal(draft, true);
    }
    setGoalModal({ open: false, editing: null });
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col lg:flex-row">
      {/* DESKTOP SIDEBAR */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-white/[0.06] bg-[#0B0B0E] px-4 py-5 justify-between">
        <div className="space-y-7">
          <div className="px-2">
            <Logo />
            <p className="mt-1.5 text-[11px] text-[#52525B]">Make promises. Keep them.</p>
          </div>

          <nav className="space-y-1" aria-label="Primary navigation">
            {DESKTOP_NAV.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/[0.08] text-[#F4F4F5]'
                      : 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${active ? 'text-[#C8FF3E]' : ''}`} />
                    {label}
                  </span>
                  {id === 'accountability' && awaitingCount > 0 && (
                    <span className="inline-flex h-4 min-w-[18px] items-center justify-center rounded-full bg-sky-400/20 px-1 text-[10px] font-semibold text-sky-300 tabular-nums">
                      {awaitingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3">
          {!pwa.isInstalled && pwa.canPromptInstall && (
            <button
              type="button"
              onClick={pwa.promptInstall}
              className="w-full flex items-center justify-center gap-2 h-9 rounded-xl bg-[#C8FF3E]/12 border border-[#C8FF3E]/25 text-xs font-medium text-[#C8FF3E] hover:bg-[#C8FF3E]/20 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Install DOIT
            </button>
          )}

          {activeTimerCommitment && (
            <button
              type="button"
              onClick={() => setSelectedCommitmentId(activeTimerCommitment.id)}
              className="w-full rounded-xl bg-[#18181B] border border-[#C8FF3E]/25 px-3 py-2 text-left cursor-pointer"
            >
              <p className="text-[10px] uppercase tracking-wider text-[#C8FF3E]">Focus running</p>
              <p className="text-xs text-[#F4F4F5] truncate mt-0.5">{activeTimerCommitment.title}</p>
              <p className="font-mono text-sm font-semibold text-[#C8FF3E] tabular-nums mt-0.5">
                {formatClock(store.remainingMs)}
              </p>
            </button>
          )}

          <div className="px-2 flex items-center justify-between text-[11px] text-[#71717A]">
            <span className="truncate">
              {store.authUser ? store.authUser.email : store.profile.name || 'Local workspace'}
            </span>
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                !store.isOnline ? 'bg-amber-400' : store.authUser ? 'bg-[#C8FF3E]' : 'bg-[#52525B]'
              }`}
              title={!store.isOnline ? 'Offline' : store.authUser ? 'Synced' : 'Local storage'}
            />
          </div>
        </div>
      </aside>

      {/* MOBILE TOP BAR */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between border-b border-white/[0.06] bg-[#09090B]/92 backdrop-blur-md safe-top">
        <Logo />
        <div className="flex items-center gap-2">
          {!store.isOnline && (
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 bg-amber-400/10 px-2 py-0.5 rounded-full">
              <WifiOff className="h-3 w-3" />
              Offline
            </span>
          )}
          {activeTimerCommitment && (
            <button
              type="button"
              onClick={() => setSelectedCommitmentId(activeTimerCommitment.id)}
              className="h-7 px-2.5 rounded-full bg-[#C8FF3E]/15 border border-[#C8FF3E]/30 text-[11px] font-mono text-[#C8FF3E] tabular-nums cursor-pointer"
            >
              {formatClock(store.remainingMs)}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('insights')}
            aria-label="Insights"
            className={`p-2 rounded-lg cursor-pointer ${
              tab === 'insights' ? 'bg-white/10 text-[#C8FF3E]' : 'text-[#71717A]'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <div className="flex-1 min-w-0 flex flex-col">
        {!store.isOnline && (
          <div className="hidden lg:flex items-center gap-2 bg-amber-400/10 border-b border-amber-400/20 px-6 py-2 text-xs text-amber-200">
            <WifiOff className="h-3.5 w-3.5" />
            Offline mode — changes are saved locally and will remain available without internet.
          </div>
        )}

        {store.error && (
          <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 mt-4">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-2.5 text-xs text-red-300">
              <span>{store.error}</span>
              <button
                type="button"
                onClick={store.dismissError}
                aria-label="Dismiss error"
                className="text-red-300/70 hover:text-red-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1">
          {tab === 'today' && !installDismissed && (
            <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 pt-5">
              <InstallBanner
                canPromptInstall={pwa.canPromptInstall}
                isIos={pwa.isIos}
                isInstalled={pwa.isInstalled}
                onInstall={pwa.promptInstall}
                onDismiss={() => setInstallDismissed(true)}
              />
            </div>
          )}

          {tab === 'schedule' ? (
            <SchedulePage
              todayCommitments={store.todayCommitments}
              hasUnscheduledGoals={hasUnscheduledGoals}
              execution={store.execution}
              onSyncFromGoals={store.scheduleRemainingGoalsForToday}
              onSelectCommitment={(id) => setSelectedCommitmentId(id)}
              onQuickSnooze={(id) => store.snoozeCommitment(id)}
            />
          ) : tab === 'goals' ? (
            <MyGoalsPage
              goals={store.goals}
              onCreate={() => setGoalModal({ open: true, editing: null })}
              onEdit={(g) => setGoalModal({ open: true, editing: g })}
              onTogglePause={store.toggleGoalPaused}
              onDelete={store.deleteGoal}
            />
          ) : tab === 'accountability' ? (
            <AccountabilityPage
              evidence={store.evidence}
              commitments={store.commitments}
              onReviewEvidence={store.reviewEvidence}
              onOpenCommitment={(id) => setSelectedCommitmentId(id)}
            />
          ) : tab === 'insights' ? (
            <InsightsPage insights={store.insights} />
          ) : tab === 'settings' ? (
            <SettingsPage
              profile={store.profile}
              preferences={store.preferences}
              fullState={store.state}
              firebaseConfigured={store.firebaseConfigured}
              authUser={store.authUser}
              notificationPermission={store.notificationPermission}
              pushSupport={store.pushSupport}
              pushSubscribed={store.pushSubscribed}
              pushMessage={store.pushMessage}
              canPromptInstall={pwa.canPromptInstall}
              isInstalled={pwa.isInstalled}
              isIos={pwa.isIos}
              onPromptInstall={pwa.promptInstall}
              onUpdateProfile={store.updateProfile}
              onUpdatePreferences={store.updatePreferences}
              onEnableWebPush={store.enableWebPush}
              onSendTestNotification={store.sendTestNotification}
              onSignIn={store.signInWithEmail}
              onSignUp={store.signUpWithEmail}
              onSignOut={store.signOut}
              onClearAllData={store.clearAllData}
            />
          ) : (
            <TodayPage
              profileName={store.profile.name}
              dayStartTime={store.preferences.dayStartTime}
              dayEndTime={store.preferences.dayEndTime}
              insights={store.insights}
              todayCommitments={store.todayCommitments}
              execution={store.execution}
              onBuildDay={store.commitDraftGoalsToDay}
              onOpenFullEditor={() => setGoalModal({ open: true, editing: null })}
              onSelectCommitment={(id) => setSelectedCommitmentId(id)}
              onGoToSchedule={() => setTab('schedule')}
            />
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM NAVIGATION (thumb-friendly) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-white/[0.08] bg-[#0B0B0E]/95 backdrop-blur-md safe-bottom"
      >
        <div className="grid grid-cols-5 h-16">
          {MOBILE_NAV.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative flex flex-col items-center justify-center gap-1 cursor-pointer ${
                  active ? 'text-[#C8FF3E]' : 'text-[#71717A]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium">{label}</span>
                {id === 'accountability' && awaitingCount > 0 && (
                  <span className="absolute top-2 right-5 h-2 w-2 rounded-full bg-sky-400" />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Brief floating notice toast */}
      {store.notice && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#18181B] border border-[#C8FF3E]/30 px-4 py-2 text-xs text-[#C8FF3E] shadow-xl animate-fade-in">
          {store.notice}
        </div>
      )}

      {/* Service worker registration & update prompt */}
      <UpdateToast />

      {/* Goal Editor Modal */}
      {goalModal.open && (
        <GoalEditorModal
          initial={goalModal.editing}
          onSave={handleSaveGoal}
          onClose={() => setGoalModal({ open: false, editing: null })}
        />
      )}

      {/* Commitment Detail & Mobile Full-Screen Execution Drawer */}
      {selectedCommitment && (
        <CommitmentDetailDrawer
          commitment={selectedCommitment}
          evidenceList={store.evidence}
          execution={store.execution}
          elapsedMs={store.elapsedMs}
          remainingMs={store.remainingMs}
          overtimeMs={store.overtimeMs}
          timerFraction={store.timerFraction}
          defaultSnoozeMinutes={store.preferences.defaultSnoozeMinutes}
          onClose={() => setSelectedCommitmentId(null)}
          onStartFocus={store.startCommitmentFocus}
          onPauseFocus={store.pauseCommitmentFocus}
          onResetFocus={store.resetCommitmentFocus}
          onSubmitSelf={store.submitSelfConfirmation}
          onSubmitTimer={store.submitFocusTimerProof}
          onSubmitMedia={store.submitMediaProof}
          onReviewEvidence={store.reviewEvidence}
          onSnooze={store.snoozeCommitment}
          onReschedule={store.rescheduleCommitment}
          onDelete={store.deleteCommitment}
        />
      )}
    </div>
  );
}

export default App;
