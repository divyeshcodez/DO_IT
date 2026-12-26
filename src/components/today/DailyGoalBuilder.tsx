import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  Check,
  Clock,
  HelpCircle,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { verificationLabel } from '../../lib/accountabilityEngine';
import type { AiScheduleItem } from '../../lib/aiPlannerSchema';
import { parseNaturalLanguageGoals, toLocalDateKey } from '../../lib/goalPlanner';
import { requestSarvamPlan, SarvamPlanError } from '../../services/sarvamProvider';
import type {
  Commitment,
  DraftGoalInput,
  GoalCategory,
  VerificationMethod,
} from '../../lib/types';

interface DailyGoalBuilderProps {
  dayStartTime: string;
  dayEndTime: string;
  existingCommitments: Commitment[];
  onBuildDay: (drafts: DraftGoalInput[]) => { createdCount: number; conflicts: string[] };
  onOpenFullEditor: () => void;
}

const SAMPLE_LINES = [
  'Drink water every 30 minutes from 9 AM to 9 PM',
  'Study Java for 2 hours every day',
  'Exercise at 6 PM for 30 minutes',
  'Read 10 pages before sleeping',
].join('\n');

export function DailyGoalBuilder({
  dayStartTime,
  dayEndTime,
  existingCommitments,
  onBuildDay,
  onOpenFullEditor,
}: DailyGoalBuilderProps) {
  const [rawInput, setRawInput] = useState('');
  const [isPlanning, setIsPlanning] = useState(false);
  const [planSource, setPlanSource] = useState<'sarvam-ai' | 'local' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftGoalInput[]>([]);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiSchedule, setAiSchedule] = useState<AiScheduleItem[]>([]);
  const [aiConflicts, setAiConflicts] = useState<string[]>([]);
  const [aiClarifications, setAiClarifications] = useState<string[]>([]);
  const [aiMeta, setAiMeta] = useState<{
    model: string;
    latencyMs: number;
    totalTokens?: number;
    remainingToday: number | null;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; conflicts: string[] } | null>(null);

  function clearPlanReview() {
    setDrafts([]);
    setPlanSource(null);
    setAiSummary(null);
    setAiSchedule([]);
    setAiConflicts([]);
    setAiClarifications([]);
    setAiMeta(null);
  }

  async function handleBuildWithSarvam() {
    const trimmed = rawInput.trim();
    if (!trimmed || isPlanning) return;

    setIsPlanning(true);
    setAiError(null);
    setFeedback(null);

    try {
      const timezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
          : 'Asia/Kolkata';

      const result = await requestSarvamPlan({
        prompt: trimmed,
        currentDate: toLocalDateKey(),
        timezone,
        dayStartTime,
        dayEndTime,
        existingCommitments,
      });

      setDrafts(result.drafts);
      setPlanSource('sarvam-ai');
      setAiSummary(result.summary);
      setAiSchedule(result.schedule);
      setAiConflicts(result.conflicts);
      setAiClarifications(result.clarifications);
      setAiMeta({
        model: result.meta.model,
        latencyMs: result.meta.latencyMs,
        totalTokens: result.meta.usage?.total_tokens,
        remainingToday: result.meta.remainingToday,
      });
      setRawInput('');
    } catch (err) {
      // Never silently fake an AI response — show the actual error clearly.
      if (err instanceof SarvamPlanError) {
        setAiError(err.message);
      } else {
        setAiError('Unable to reach Sarvam AI. Please try again or parse locally.');
      }
    } finally {
      setIsPlanning(false);
    }
  }

  function handleParseLocally() {
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    const parsed = parseNaturalLanguageGoals(trimmed, dayStartTime, dayEndTime);
    if (parsed.length === 0) return;

    setDrafts(parsed);
    setPlanSource('local');
    setAiError(null);
    setAiSummary(`Parsed ${parsed.length} goal${parsed.length === 1 ? '' : 's'} with the local offline parser (not AI).`);
    setAiSchedule([]);
    setAiConflicts([]);
    setAiClarifications(
      parsed.filter((p) => p.clarification).map((p) => `${p.title}: ${p.clarification}`)
    );
    setAiMeta(null);
    setRawInput('');
    setFeedback(null);
  }

  function updateDraft(id: string, patch: Partial<DraftGoalInput>) {
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === id
          ? {
              ...d,
              ...patch,
              clarification: patch.durationMinutes || patch.startTime ? null : d.clarification,
            }
          : d
      )
    );
  }

  function removeDraft(id: string) {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  }

  function handleConfirmSchedule() {
    if (drafts.length === 0) return;
    const result = onBuildDay(drafts);
    clearPlanReview();
    setAiError(null);
    setFeedback({
      message: `Saved ${result.createdCount} commitment${result.createdCount === 1 ? '' : 's'} to your day.`,
      conflicts: result.conflicts,
    });
  }

  return (
    <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5]">
            What do you want to accomplish today?
          </h2>
          <p className="text-xs text-[#71717A] mt-0.5">
            Supports English, Hindi, and Hinglish. Review every suggested goal before saving.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenFullEditor}
          className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#C8FF3E] transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Detailed form
        </button>
      </div>

      {/* Multi-goal input */}
      <div className="rounded-xl bg-[#09090B]/70 border border-white/[0.08] p-3 focus-within:border-white/20 transition-colors">
        <textarea
          value={rawInput}
          onChange={(e) => {
            setRawInput(e.target.value);
            if (aiError) setAiError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleBuildWithSarvam();
            }
          }}
          rows={3}
          disabled={isPlanning}
          placeholder="e.g. Drink water every 30 min from 9 AM to 9 PM, Study Java for 2 hours after college, Exercise at 6 PM..."
          className="w-full resize-none bg-transparent text-sm leading-relaxed text-[#F4F4F5] placeholder:text-[#52525B] focus:outline-none disabled:opacity-60"
        />
        <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] text-[#71717A]">
            <Sparkles className="h-3 w-3 text-[#C8FF3E]/80" />
            <span>Sarvam AI (sarvam-105b)</span>
            <button
              type="button"
              onClick={() => {
                setRawInput(SAMPLE_LINES);
                setAiError(null);
              }}
              className="px-2 py-0.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors cursor-pointer"
            >
              Example
            </button>
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={!rawInput.trim() || isPlanning}
            onClick={() => void handleBuildWithSarvam()}
          >
            {isPlanning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Planning…
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                Build My Day
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Explicit error message — never silently faking AI output */}
      {aiError && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3.5 space-y-2.5 text-xs">
          <p className="flex items-start gap-2 text-red-200 leading-relaxed">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
            <span>{aiError}</span>
          </p>
          {rawInput.trim() && (
            <div className="flex items-center gap-2 pl-6">
              <Button variant="secondary" size="sm" onClick={handleParseLocally}>
                Parse locally (offline)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Proposed plan review (user MUST confirm before saving) */}
      {drafts.length > 0 && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#A1A1AA]">
                Review proposed plan ({drafts.length})
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full ${
                  planSource === 'sarvam-ai'
                    ? 'bg-[#C8FF3E]/15 text-[#C8FF3E]'
                    : 'bg-white/[0.08] text-[#A1A1AA]'
                }`}
              >
                {planSource === 'sarvam-ai' ? 'Sarvam AI' : 'Local parser'}
              </span>
            </div>
            <button
              type="button"
              onClick={clearPlanReview}
              className="text-[11px] text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
            >
              Discard
            </button>
          </div>

          {aiSummary && (
            <div className="rounded-xl bg-[#09090B]/60 border border-white/[0.06] px-3 py-2 text-xs text-[#A1A1AA] space-y-1">
              <p>{aiSummary}</p>
              {aiMeta && (
                <p className="text-[10px] text-[#52525B] tabular-nums">
                  {aiMeta.model} · {aiMeta.latencyMs}ms
                  {aiMeta.totalTokens ? ` · ${aiMeta.totalTokens} tokens` : ''}
                  {aiMeta.remainingToday !== null ? ` · ${aiMeta.remainingToday} requests left today` : ''}
                </p>
              )}
            </div>
          )}

          {aiConflicts.length > 0 && (
            <div className="rounded-xl bg-amber-400/10 border border-amber-400/25 p-3 space-y-1 text-xs text-amber-200">
              <p className="inline-flex items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Scheduling conflicts detected
              </p>
              {aiConflicts.map((c) => (
                <p key={c} className="text-[11px] pl-5 text-amber-200/90">
                  {c}
                </p>
              ))}
            </div>
          )}

          {aiClarifications.length > 0 && (
            <div className="rounded-xl bg-sky-400/10 border border-sky-400/25 p-3 space-y-1 text-xs text-sky-200">
              <p className="inline-flex items-center gap-1.5 font-medium">
                <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                Needs clarification
              </p>
              {aiClarifications.map((q) => (
                <p key={q} className="text-[11px] pl-5 text-sky-200/90">
                  {q}
                </p>
              ))}
            </div>
          )}

          {aiSchedule.length > 0 && (
            <div className="rounded-xl bg-[#09090B]/50 border border-white/[0.06] p-3 space-y-1.5">
              <p className="text-[10px] uppercase tracking-[0.12em] text-[#71717A]">
                Suggested timeline
              </p>
              {aiSchedule.map((slot, idx) => (
                <div
                  key={`${slot.start_time}-${idx}`}
                  className="flex items-baseline justify-between gap-2 text-xs tabular-nums"
                >
                  <span className="text-[#F4F4F5] truncate">
                    <span className="font-mono text-[#C8FF3E] mr-2">
                      {slot.start_time}–{slot.end_time}
                    </span>
                    {slot.title}
                  </span>
                  {slot.note && (
                    <span className="text-[10px] text-[#71717A] truncate max-w-[140px]">
                      {slot.note}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Editable goal drafts */}
          <ul className="space-y-2">
            {drafts.map((draft) => (
              <li
                key={draft.id}
                className="rounded-xl bg-[#09090B]/60 border border-white/[0.08] p-3 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => updateDraft(draft.id, { title: e.target.value })}
                    className="flex-1 bg-transparent text-sm font-medium text-[#F4F4F5] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => removeDraft(draft.id)}
                    aria-label={`Remove ${draft.title}`}
                    className="p-1 text-[#52525B] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#18181B] border border-white/[0.07] text-[#A1A1AA]">
                    <Clock className="h-3 w-3" />
                    <input
                      type="time"
                      value={draft.startTime ?? ''}
                      onChange={(e) => updateDraft(draft.id, { startTime: e.target.value || null })}
                      className="bg-transparent text-[#F4F4F5] focus:outline-none"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#18181B] border border-white/[0.07] text-[#A1A1AA]">
                    <input
                      type="number"
                      min={1}
                      max={480}
                      value={draft.durationMinutes}
                      onChange={(e) =>
                        updateDraft(draft.id, {
                          durationMinutes: Math.max(1, Number(e.target.value) || 5),
                        })
                      }
                      className="w-10 bg-transparent text-[#F4F4F5] tabular-nums focus:outline-none text-center"
                    />
                    <span>min</span>
                  </label>

                  <select
                    value={draft.category}
                    onChange={(e) =>
                      updateDraft(draft.id, { category: e.target.value as GoalCategory })
                    }
                    className="h-[26px] px-2 rounded-md bg-[#18181B] border border-white/[0.07] text-[#F4F4F5] capitalize focus:outline-none"
                  >
                    {['study', 'health', 'fitness', 'work', 'reading', 'personal', 'other'].map((c) => (
                      <option key={c} value={c} className="bg-[#18181B]">
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={draft.verificationMethod}
                    onChange={(e) =>
                      updateDraft(draft.id, {
                        verificationMethod: e.target.value as VerificationMethod,
                      })
                    }
                    className="h-[26px] px-2 rounded-md bg-[#18181B] border border-white/[0.07] text-[#C8FF3E] focus:outline-none"
                  >
                    {(['self', 'timer', 'camera', 'upload', 'ai_future'] as const).map((m) => (
                      <option key={m} value={m} className="bg-[#18181B] text-[#F4F4F5]">
                        {verificationLabel(m)}
                      </option>
                    ))}
                  </select>

                  {draft.recurrence === 'interval' && draft.reminderIntervalMinutes && (
                    <span className="px-2 py-1 rounded-md bg-white/[0.06] text-[#A1A1AA]">
                      Every {draft.reminderIntervalMinutes}m
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <Button variant="primary" size="lg" className="w-full" onClick={handleConfirmSchedule}>
            <CalendarPlus className="h-4 w-4" />
            Confirm & Save Plan ({drafts.length} {drafts.length === 1 ? 'goal' : 'goals'})
          </Button>
        </div>
      )}

      {/* Saved confirmation feedback */}
      {feedback && (
        <div className="rounded-xl bg-[#C8FF3E]/10 border border-[#C8FF3E]/25 px-3.5 py-2.5 text-xs text-[#C8FF3E] space-y-1">
          <p className="inline-flex items-center gap-1.5 font-medium">
            <Check className="h-3.5 w-3.5" />
            {feedback.message}
          </p>
          {feedback.conflicts.map((conflict) => (
            <p key={conflict} className="text-[11px] text-amber-200">
              {conflict}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
