import { useState } from 'react';
import { Bell, Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { verificationLabel } from '../lib/accountabilityEngine';
import { formatTime12h } from '../lib/executionEngine';
import type { Goal } from '../lib/types';

interface MyGoalsPageProps {
  goals: Goal[];
  onCreate: () => void;
  onEdit: (goal: Goal) => void;
  onTogglePause: (goalId: string) => void;
  onDelete: (goalId: string) => void;
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function recurrenceSummary(goal: Goal): string {
  if (goal.recurrence === 'interval') {
    return `Every ${goal.reminderIntervalMinutes ?? 30}m (${goal.startTime ? formatTime12h(goal.startTime) : '9 AM'}–${goal.endTime ? formatTime12h(goal.endTime) : '9 PM'})`;
  }
  if (goal.recurrence === 'daily') return 'Daily';
  if (goal.recurrence === 'weekly' || goal.recurrence === 'custom') {
    return goal.recurrenceDays.map((d) => WEEKDAY_SHORT[d]).join(', ') || 'Weekly';
  }
  return goal.deadline ? `Once · ${goal.deadline}` : 'One-time';
}

export function MyGoalsPage({
  goals,
  onCreate,
  onEdit,
  onTogglePause,
  onDelete,
}: MyGoalsPageProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'paused'>('all');

  const filtered = goals.filter((g) => {
    if (filter === 'active') return !g.paused;
    if (filter === 'paused') return g.paused;
    return true;
  });

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 pt-8 pb-24 animate-fade-in">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-[#F4F4F5]">My Goals</h1>
          <p className="mt-1.5 text-sm text-[#A1A1AA]">
            Recurring promises, reminders, and verification policies.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={onCreate}>
          <Plus className="h-4 w-4" />
          New goal
        </Button>
      </header>

      <div className="flex items-center gap-1.5 mb-5">
        {(['all', 'active', 'paused'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
              filter === key
                ? 'bg-white/[0.1] text-[#F4F4F5]'
                : 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.04]'
            }`}
          >
            {key} ({key === 'all' ? goals.length : key === 'active' ? goals.filter((g) => !g.paused).length : goals.filter((g) => g.paused).length})
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.08] px-6 py-14 text-center">
          <p className="text-sm text-[#A1A1AA]">No goals in this view yet.</p>
          <Button variant="secondary" size="sm" onClick={onCreate} className="mt-4">
            <Plus className="h-3.5 w-3.5" />
            Create your first goal
          </Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {filtered.map((goal) => (
            <li
              key={goal.id}
              className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                goal.paused
                  ? 'bg-[#18181B]/45 border-white/[0.05]'
                  : 'bg-[#18181B] border-white/[0.08] hover:border-white/[0.15]'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      className={`text-[15px] font-medium ${
                        goal.paused ? 'text-[#71717A]' : 'text-[#F4F4F5]'
                      }`}
                    >
                      {goal.title}
                    </h2>
                    {goal.paused && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.06] text-[#71717A]">
                        Paused
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[10px] capitalize bg-white/[0.05] text-[#A1A1AA]">
                      {goal.priority}
                    </span>
                  </div>

                  {goal.description && (
                    <p className="mt-1 text-xs text-[#71717A]">{goal.description}</p>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#71717A]">
                    <span className="inline-flex items-center gap-1.5">
                      <Repeat className="h-3 w-3" />
                      {recurrenceSummary(goal)}
                    </span>
                    {goal.startTime && goal.recurrence !== 'interval' && (
                      <span className="tabular-nums">{formatTime12h(goal.startTime)}</span>
                    )}
                    <span className="tabular-nums">{goal.durationMinutes} min</span>
                    <span className="text-[#C8FF3E]/85">
                      {verificationLabel(goal.verificationMethod)}
                    </span>
                    {goal.reminderEnabled && (
                      <span className="inline-flex items-center gap-1">
                        <Bell className="h-3 w-3" />
                        Reminder on
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onTogglePause(goal.id)}
                    title={goal.paused ? 'Resume goal' : 'Pause goal'}
                  >
                    {goal.paused ? (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        Resume
                      </>
                    ) : (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        Pause
                      </>
                    )}
                  </Button>
                  <button
                    type="button"
                    onClick={() => onEdit(goal)}
                    aria-label={`Edit ${goal.title}`}
                    className="p-2 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.06] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(goal.id)}
                    aria-label={`Delete ${goal.title}`}
                    className="p-2 rounded-lg text-[#71717A] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
