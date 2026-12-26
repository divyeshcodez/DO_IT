import { BarChart3 } from 'lucide-react';
import { ProgressBar } from '../components/ui/ProgressBar';
import type { InsightsData } from '../lib/analytics';
import { formatDurationMs } from '../lib/executionEngine';

export function InsightsPage({ insights }: { insights: InsightsData }) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-28 lg:pb-16 animate-fade-in">
      <header className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em]">Insights</h1>
        <p className="mt-1 text-sm text-[#A1A1AA]">
          Real accountability metrics — zero hardcoded or simulated charts.
        </p>
      </header>

      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
        <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-[#71717A]">Today</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums">{insights.today.completionPct}%</p>
          <p className="text-[11px] text-[#71717A] mt-0.5 tabular-nums">
            {insights.today.completed}/{insights.today.planned} kept
          </p>
        </div>
        <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-[#71717A]">Weekly</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums">{insights.weeklyCompletionPct}%</p>
          <p className="text-[11px] text-[#71717A] mt-0.5 tabular-nums">
            {insights.weeklyCompleted} kept · {insights.weeklyMissed} missed
          </p>
        </div>
        <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-[#71717A]">Streak</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#C8FF3E] tabular-nums">
            {insights.streakDays}d
          </p>
          <p className="text-[11px] text-[#71717A] mt-0.5">Active days</p>
        </div>
        <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-[#71717A]">Focus time</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums">
            {insights.totalFocusMs > 0 ? formatDurationMs(insights.totalFocusMs) : '0m'}
          </p>
          <p className="text-[11px] text-[#71717A] mt-0.5">Wall-clock</p>
        </div>
      </section>

      {!insights.hasEnoughDataForCharts ? (
        <div className="rounded-2xl border border-dashed border-white/[0.08] px-6 py-14 text-center">
          <BarChart3 className="h-6 w-6 text-[#52525B] mx-auto mb-3" />
          <p className="text-sm font-medium text-[#A1A1AA]">Not enough data for charts yet.</p>
          <p className="mt-1 text-xs text-[#71717A] max-w-md mx-auto">
            Complete or resolve at least 2 commitments to unlock your 7-day completion trend and category performance breakdown.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl bg-[#18181B] border border-white/[0.08] p-5">
            <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-[#71717A] mb-5">
              7-day completion rate
            </h2>
            <div className="grid grid-cols-7 gap-3 items-end h-44">
              {insights.last7Days.map((day) => (
                <div key={day.date} className="flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[10px] text-[#A1A1AA] tabular-nums">
                    {day.planned > 0 ? `${day.pct}%` : '—'}
                  </span>
                  <div className="w-full max-w-[34px] h-28 rounded-lg bg-white/[0.04] overflow-hidden flex items-end">
                    <div
                      className="w-full rounded-t-md bg-[#C8FF3E] transition-all duration-300"
                      style={{ height: `${day.pct}%`, opacity: day.planned > 0 ? 1 : 0 }}
                    />
                  </div>
                  <span className="text-[11px] text-[#71717A]">{day.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-[#18181B] border border-white/[0.08] p-5 space-y-4">
            <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-[#71717A]">
              Category performance
            </h2>
            <ul className="space-y-3">
              {insights.categories.map((cat) => (
                <li key={cat.category} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="capitalize font-medium">{cat.category}</span>
                    <span className="text-[#A1A1AA] tabular-nums">
                      {cat.rate}% ({cat.completed}/{cat.total})
                    </span>
                  </div>
                  <ProgressBar value={cat.rate} className="h-1.5" />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
