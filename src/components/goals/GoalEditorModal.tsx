import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { Button } from '../ui/Button';
import { defaultVerificationPrompt, toLocalDateKey } from '../../lib/goalPlanner';
import type {
  DraftGoalInput,
  Goal,
  GoalCategory,
  GoalPriority,
  RecurrenceType,
  VerificationMethod,
} from '../../lib/types';

interface GoalEditorModalProps {
  initial?: Goal | null;
  onSave: (draft: DraftGoalInput) => void;
  onClose: () => void;
}

const CATEGORIES: GoalCategory[] = ['study', 'health', 'fitness', 'work', 'reading', 'personal', 'other'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const VERIFICATION_OPTIONS: Array<{ value: VerificationMethod; label: string; desc: string }> = [
  { value: 'self', label: 'Self confirmation', desc: 'Honest check-in with optional note' },
  { value: 'timer', label: 'Focus timer', desc: 'Requires wall-clock timer session (>= 90%)' },
  { value: 'camera', label: 'Camera evidence', desc: 'Single still photo captured with consent' },
  { value: 'upload', label: 'Photo upload', desc: 'Upload screenshot or photo proof' },
  { value: 'ai_future', label: 'Future AI verification', desc: 'Queued manually until AI backend is connected' },
];

export function GoalEditorModal({ initial, onSave, onClose }: GoalEditorModalProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState<GoalCategory>(initial?.category ?? 'study');
  const [startTime, setStartTime] = useState(initial?.startTime ?? '');
  const [endTime, setEndTime] = useState(initial?.endTime ?? '21:00');
  const [deadline, setDeadline] = useState(initial?.deadline ?? toLocalDateKey());
  const [durationMinutes, setDurationMinutes] = useState(initial?.durationMinutes ?? 30);
  const [recurrence, setRecurrence] = useState<RecurrenceType>(initial?.recurrence ?? 'once');
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>(
    initial?.recurrenceDays ?? [1, 2, 3, 4, 5]
  );
  const [reminderIntervalMinutes, setReminderIntervalMinutes] = useState(
    initial?.reminderIntervalMinutes ?? 30
  );
  const [reminderEnabled, setReminderEnabled] = useState(initial?.reminderEnabled ?? true);
  const [priority, setPriority] = useState<GoalPriority>(initial?.priority ?? 'medium');
  const [verificationMethod, setVerificationMethod] = useState<VerificationMethod>(
    initial?.verificationMethod ?? 'timer'
  );
  const [verificationPrompt, setVerificationPrompt] = useState(
    initial?.verificationPrompt ?? ''
  );
  const [error, setError] = useState<string | null>(null);

  function toggleDay(day: number) {
    setRecurrenceDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Goal title is required.');
      return;
    }
    setError(null);
    onSave({
      id: initial?.id ?? `draft_${Math.random().toString(36).slice(2, 9)}`,
      title: title.trim(),
      description: description.trim(),
      category,
      startTime: startTime || null,
      endTime: recurrence === 'interval' ? endTime || '21:00' : null,
      deadline: deadline || null,
      durationMinutes: Math.max(1, Number(durationMinutes) || 30),
      recurrence,
      recurrenceDays:
        recurrence === 'weekly' || recurrence === 'custom'
          ? recurrenceDays.length > 0
            ? recurrenceDays
            : [new Date().getDay()]
          : recurrence === 'daily' || recurrence === 'interval'
            ? [0, 1, 2, 3, 4, 5, 6]
            : [],
      reminderIntervalMinutes:
        recurrence === 'interval' ? Math.max(15, Number(reminderIntervalMinutes) || 30) : null,
      reminderEnabled,
      priority,
      verificationMethod,
      verificationPrompt:
        verificationPrompt.trim() ||
        defaultVerificationPrompt(verificationMethod, category, title.trim()),
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Edit goal' : 'Create goal'}
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#111114] border border-white/10 shadow-2xl animate-fade-in">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-white/[0.08] bg-[#111114]">
          <h2 className="text-base font-semibold text-[#F4F4F5]">
            {initial ? 'Edit goal' : 'New goal commitment'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.06] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Goal title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Study Java for 60 minutes"
              autoFocus
              className="w-full h-10 rounded-xl bg-[#18181B] border border-white/10 px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:outline-none focus:border-[#C8FF3E]/50"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">Description (optional)</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="What does keeping this promise look like?"
              className="w-full rounded-xl bg-[#18181B] border border-white/10 px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:outline-none focus:border-[#C8FF3E]/50 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as GoalCategory)}
                className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] capitalize focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} className="bg-[#18181B]">
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as GoalPriority)}
                className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] capitalize focus:outline-none"
              >
                <option value="high" className="bg-[#18181B]">High</option>
                <option value="medium" className="bg-[#18181B]">Medium</option>
                <option value="low" className="bg-[#18181B]">Low</option>
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Duration (min)</label>
              <input
                type="number"
                min={1}
                max={480}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Start time</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Deadline</label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] focus:outline-none"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Recurrence</label>
              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as RecurrenceType)}
                className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] focus:outline-none"
              >
                <option value="once" className="bg-[#18181B]">One-time</option>
                <option value="daily" className="bg-[#18181B]">Daily</option>
                <option value="weekly" className="bg-[#18181B]">Weekly</option>
                <option value="custom" className="bg-[#18181B]">Custom days</option>
                <option value="interval" className="bg-[#18181B]">Every X min</option>
              </select>
            </div>
          </div>

          {recurrence === 'interval' && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#18181B]/70 border border-white/[0.06]">
              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1">Repeat every (min)</label>
                <input
                  type="number"
                  min={15}
                  max={360}
                  step={15}
                  value={reminderIntervalMinutes}
                  onChange={(e) => setReminderIntervalMinutes(Number(e.target.value))}
                  className="w-full h-8 rounded-lg bg-[#09090B] border border-white/10 px-2.5 text-xs text-[#F4F4F5] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1">Until time</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full h-8 rounded-lg bg-[#09090B] border border-white/10 px-2.5 text-xs text-[#F4F4F5]"
                />
              </div>
            </div>
          )}

          {(recurrence === 'weekly' || recurrence === 'custom') && (
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((label, idx) => {
                const active = recurrenceDays.includes(idx);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleDay(idx)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C8FF3E]/15 border-[#C8FF3E]/40 text-[#C8FF3E]'
                        : 'bg-[#18181B] border-white/[0.08] text-[#71717A] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Verification method */}
          <div className="space-y-2 pt-1">
            <label className="block text-xs text-[#A1A1AA]">Verification policy</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {VERIFICATION_OPTIONS.map((opt) => {
                const selected = verificationMethod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setVerificationMethod(opt.value)}
                    className={`text-left rounded-xl p-2.5 border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#C8FF3E]/10 border-[#C8FF3E]/40'
                        : 'bg-[#18181B] border-white/[0.08] hover:border-white/16'
                    }`}
                  >
                    <p className={`text-xs font-medium ${selected ? 'text-[#C8FF3E]' : 'text-[#F4F4F5]'}`}>
                      {opt.label}
                    </p>
                    <p className="text-[11px] text-[#71717A] mt-0.5">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">
              Evidence instructions (optional)
            </label>
            <input
              type="text"
              value={verificationPrompt}
              onChange={(e) => setVerificationPrompt(e.target.value)}
              placeholder={defaultVerificationPrompt(verificationMethod, category, title || 'this goal')}
              className="w-full h-9 rounded-lg bg-[#18181B] border border-white/10 px-3 text-xs text-[#F4F4F5] placeholder:text-[#52525B] focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#A1A1AA] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={reminderEnabled}
              onChange={(e) => setReminderEnabled(e.target.checked)}
              className="accent-[#C8FF3E] h-4 w-4 rounded"
            />
            Send reminder notification at scheduled time
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
            <Button variant="ghost" size="md" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md">
              {initial ? 'Save changes' : 'Create goal'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
