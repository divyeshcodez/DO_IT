import { Bell, CheckCircle2, Clock, Play, RefreshCw } from 'lucide-react';
import { Button } from '../components/ui/Button';
import {
  isCompletedStatus,
  isPendingReviewStatus,
  statusLabel,
  verificationLabel,
} from '../lib/accountabilityEngine';
import { formatTime12h } from '../lib/executionEngine';
import type { AccountabilityStatus, Commitment, ExecutionSession } from '../lib/types';

interface SchedulePageProps {
  todayCommitments: Commitment[];
  hasUnscheduledGoals: boolean;
  execution: ExecutionSession;
  onSyncFromGoals: () => void;
  onSelectCommitment: (id: string) => void;
  onQuickSnooze: (id: string) => void;
}

const DOT: Record<AccountabilityStatus, string> = {
  pending: 'bg-[#52525B]',
  in_progress: 'bg-[#C8FF3E] animate-pulse-soft',
  submitted: 'bg-sky-400',
  awaiting_verification: 'bg-sky-400',
  verified: 'bg-[#C8FF3E]',
  self_confirmed: 'bg-emerald-400',
  rejected: 'bg-red-400',
  missed: 'bg-red-400',
};

export function SchedulePage({
  todayCommitments,
  hasUnscheduledGoals,
  execution,
  onSyncFromGoals,
  onSelectCommitment,
  onQuickSnooze,
}: SchedulePageProps) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-28 lg:pb-16 animate-fade-in">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em]">Schedule</h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Today&apos;s vertical timeline, upcoming reminders, and one-tap rescheduling.
          </p>
        </div>
        {hasUnscheduledGoals && (
          <Button variant="secondary" size="sm" onClick={onSyncFromGoals}>
            <RefreshCw className="h-3.5 w-3.5" />
            Sync recurring goals
          </Button>
        )}
      </header>

      {todayCommitments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.08] px-6 py-14 text-center">
          <Clock className="h-6 w-6 text-[#52525B] mx-auto mb-3" />
          <p className="text-sm text-[#A1A1AA]">No commitments scheduled for today.</p>
          <p className="mt-1 text-xs text-[#71717A]">
            Build your day from Today or add recurring promises in Goals.
          </p>
        </div>
      ) : (
        <div className="relative pl-6">
          <div aria-hidden="true" className="absolute left-[6px] top-3 bottom-3 w-px bg-white/[0.08]" />
          <ol className="space-y-3">
            {todayCommitments.map((c) => {
              const displayStatus: AccountabilityStatus =
                execution.commitmentId === c.id && execution.status === 'running'
                  ? 'in_progress'
                  : c.status;
              const done = isCompletedStatus(displayStatus);

              return (
                <li key={c.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={`absolute -left-6 top-5 h-3 w-3 rounded-full ring-4 ring-[#09090B] ${DOT[displayStatus]}`}
                  />
                  <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] hover:border-white/[0.15] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
                    <button
                      type="button"
                      onClick={() => onSelectCommitment(c.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                        <span className="font-mono text-[#F4F4F5]">
                          {formatTime12h(c.scheduledStart)} – {formatTime12h(c.scheduledEnd)}
                        </span>
                        <span className="text-[#52525B]">·</span>
                        <span
                          className={
                            done
                              ? 'text-[#C8FF3E]'
                              : isPendingReviewStatus(displayStatus)
                                ? 'text-sky-300'
                                : displayStatus === 'missed' || displayStatus === 'rejected'
                                  ? 'text-red-400'
                                  : 'text-[#A1A1AA]'
                          }
                        >
                          {statusLabel(displayStatus)}
                        </span>
                        {c.reminderAtMs && !done && (
                          <span className="inline-flex items-center gap-1 text-[#71717A]">
                            <Bell className="h-2.5 w-2.5" />
                            Reminder
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        {done && <CheckCircle2 className="h-4 w-4 text-[#C8FF3E] shrink-0" />}
                        <h2
                          className={`text-sm sm:text-[15px] font-medium truncate ${
                            done ? 'text-[#71717A] line-through' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {c.title}
                        </h2>
                      </div>
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        {c.durationMinutes} min · {verificationLabel(c.verificationMethod)} ·{' '}
                        <span className="capitalize">{c.category}</span>
                      </p>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {!done && !isPendingReviewStatus(displayStatus) && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onQuickSnooze(c.id)}
                          >
                            Snooze
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onSelectCommitment(c.id)}
                          >
                            <Play className="h-3 w-3 fill-current" />
                            Open
                          </Button>
                        </>
                      )}
                      {(done || isPendingReviewStatus(displayStatus)) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onSelectCommitment(c.id)}
                        >
                          Details
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
