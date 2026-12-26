import {
  Camera,
  CheckCircle2,
  Clock,
  Flame,
  Play,
  ShieldCheck,
  Timer,
  Upload,
} from 'lucide-react';
import { DailyGoalBuilder } from '../components/today/DailyGoalBuilder';
import { Button } from '../components/ui/Button';
import { ProgressBar } from '../components/ui/ProgressBar';
import {
  isCompletedStatus,
  isPendingReviewStatus,
  statusLabel,
  verificationLabel,
} from '../lib/accountabilityEngine';
import type { InsightsData } from '../lib/analytics';
import { formatTime12h } from '../lib/executionEngine';
import type { Commitment, DraftGoalInput, ExecutionSession, VerificationMethod } from '../lib/types';

interface TodayPageProps {
  profileName: string;
  dayStartTime: string;
  dayEndTime: string;
  insights: InsightsData;
  todayCommitments: Commitment[];
  execution: ExecutionSession;
  onBuildDay: (drafts: DraftGoalInput[]) => { createdCount: number; conflicts: string[] };
  onOpenFullEditor: () => void;
  onSelectCommitment: (id: string) => void;
  onGoToSchedule: () => void;
}

function getGreeting(name: string): string {
  const h = new Date().getHours();
  const base = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return name.trim() ? `${base}, ${name.trim()}` : base;
}

function VIcon({ method }: { method: VerificationMethod }) {
  if (method === 'timer') return <Timer className="h-3 w-3" />;
  if (method === 'camera') return <Camera className="h-3 w-3" />;
  if (method === 'upload' || method === 'ai_future') return <Upload className="h-3 w-3" />;
  return <ShieldCheck className="h-3 w-3" />;
}

export function TodayPage({
  profileName,
  dayStartTime,
  dayEndTime,
  insights,
  todayCommitments,
  execution,
  onBuildDay,
  onOpenFullEditor,
  onSelectCommitment,
  onGoToSchedule,
}: TodayPageProps) {
  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const currentAction =
    todayCommitments.find((c) => c.id === execution.commitmentId && execution.status !== 'idle') ??
    todayCommitments.find((c) => c.status === 'in_progress') ??
    todayCommitments.find((c) => c.status === 'pending' && c.scheduledAtMs <= Date.now()) ??
    todayCommitments.find((c) => c.status === 'pending') ??
    null;

  const upcomingList = todayCommitments
    .filter((c) => c.id !== currentAction?.id && !isCompletedStatus(c.status))
    .slice(0, 6);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-28 lg:pb-16 space-y-6 animate-fade-in">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#71717A]">
            {getGreeting(profileName)} · {dateLabel}
          </p>
          <h1 className="mt-1.5 text-2xl sm:text-4xl font-semibold tracking-[-0.03em]">
            Make today count.
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Make promises. Keep them.
          </p>
        </div>

        <div className="inline-flex items-center gap-2.5 self-start sm:self-auto rounded-xl bg-[#18181B] border border-white/[0.08] px-3.5 py-2">
          <Flame className={`h-4 w-4 ${insights.streakDays > 0 ? 'text-[#C8FF3E]' : 'text-[#52525B]'}`} />
          <div className="leading-tight">
            <p className="text-xs font-semibold text-[#F4F4F5] tabular-nums">
              {insights.streakDays}d streak
            </p>
            <p className="text-[10px] text-[#71717A] tabular-nums">
              {insights.today.completed}/{insights.today.planned} kept today
            </p>
          </div>
        </div>
      </header>

      {/* Progress bar + compact KPI row */}
      <section className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#A1A1AA]">Today&apos;s completion</span>
          <span className="font-semibold text-[#C8FF3E] tabular-nums">
            {insights.today.completionPct}%
          </span>
        </div>
        <ProgressBar value={insights.today.completionPct} className="h-1.5" />
        <div className="grid grid-cols-4 gap-2 pt-1 text-center text-[11px] tabular-nums">
          <div>
            <p className="font-semibold text-[#F4F4F5]">{insights.today.planned}</p>
            <p className="text-[#71717A]">Planned</p>
          </div>
          <div>
            <p className="font-semibold text-[#C8FF3E]">{insights.today.verified}</p>
            <p className="text-[#71717A]">Verified</p>
          </div>
          <div>
            <p className="font-semibold text-sky-300">{insights.today.awaitingVerification}</p>
            <p className="text-[#71717A]">Review</p>
          </div>
          <div>
            <p className={`font-semibold ${insights.today.missed > 0 ? 'text-red-400' : 'text-[#52525B]'}`}>
              {insights.today.missed}
            </p>
            <p className="text-[#71717A]">Missed</p>
          </div>
        </div>
      </section>

      {/* Current Action Spotlight */}
      {currentAction && (
        <section className="rounded-2xl bg-[#171A11] border border-[#C8FF3E]/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C8FF3E]">
              Current action · {formatTime12h(currentAction.scheduledStart)}
            </p>
            <h2 className="mt-1.5 text-lg sm:text-xl font-semibold text-[#F4F4F5] truncate">
              {currentAction.title}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06]">
                <VIcon method={currentAction.verificationMethod} />
                {verificationLabel(currentAction.verificationMethod)}
              </span>
              <span className="tabular-nums">{currentAction.durationMinutes} min</span>
            </div>
          </div>
          <Button
            variant="primary"
            size="lg"
            className="w-full sm:w-auto shrink-0"
            onClick={() => onSelectCommitment(currentAction.id)}
          >
            <Play className="h-4 w-4 fill-current" />
            {execution.commitmentId === currentAction.id && execution.status === 'running'
              ? 'Open Focus'
              : 'Start Now'}
          </Button>
        </section>
      )}

      {/* Main split grid: Quick builder + Upcoming */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6">
          <DailyGoalBuilder
            dayStartTime={dayStartTime}
            dayEndTime={dayEndTime}
            existingCommitments={todayCommitments}
            onBuildDay={onBuildDay}
            onOpenFullEditor={onOpenFullEditor}
          />
        </div>

        <section className="lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-[#71717A]">
              Upcoming today
            </h2>
            <button
              type="button"
              onClick={onGoToSchedule}
              className="text-xs text-[#A1A1AA] hover:text-[#C8FF3E] cursor-pointer"
            >
              Full timeline →
            </button>
          </div>

          {upcomingList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.08] px-5 py-10 text-center">
              <Clock className="h-5 w-5 text-[#52525B] mx-auto mb-2" />
              <p className="text-xs text-[#A1A1AA]">
                {todayCommitments.length === 0
                  ? 'Add goals to build your daily schedule.'
                  : 'All remaining commitments for today are done!'}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {upcomingList.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelectCommitment(c.id)}
                    className="w-full text-left rounded-xl bg-[#18181B] border border-white/[0.08] hover:border-white/[0.16] p-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11px] tabular-nums">
                        <span className="font-mono text-[#A1A1AA]">
                          {formatTime12h(c.scheduledStart)}
                        </span>
                        <span className="text-[#52525B]">·</span>
                        <span
                          className={
                            isPendingReviewStatus(c.status)
                              ? 'text-sky-300'
                              : c.status === 'missed'
                                ? 'text-red-400'
                                : 'text-[#71717A]'
                          }
                        >
                          {statusLabel(c.status)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-[#F4F4F5] truncate">{c.title}</p>
                    </div>
                    <span className="text-[11px] text-[#71717A] tabular-nums shrink-0">
                      {c.durationMinutes}m
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {todayCommitments.some((c) => isCompletedStatus(c.status)) && (
            <div className="pt-2 flex items-center gap-2 text-xs text-[#71717A]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#C8FF3E]" />
              <span>
                {todayCommitments.filter((c) => isCompletedStatus(c.status)).length} kept today
              </span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
