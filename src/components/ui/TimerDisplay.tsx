import { formatClock } from '../../lib/executionEngine';
import type { ExecutionStatus } from '../../lib/types';

interface TimerDisplayProps {
  remainingMs: number;
  overtimeMs: number;
  fraction: number; // 0 to 1
  status: ExecutionStatus;
  size?: 'popup' | 'hero';
}

export function TimerDisplay({
  remainingMs,
  overtimeMs,
  fraction,
  status,
  size = 'hero',
}: TimerDisplayProps) {
  const isOvertime = overtimeMs > 0;
  const displayClock = isOvertime
    ? `+${formatClock(overtimeMs)}`
    : formatClock(remainingMs);

  if (size === 'popup') {
    return (
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <span
            className={`font-mono text-2xl font-semibold tracking-tight tabular-nums ${
              isOvertime
                ? 'text-amber-400'
                : status === 'running'
                  ? 'text-[#C8FF3E]'
                  : 'text-[#F4F4F5]'
            }`}
          >
            {displayClock}
          </span>
          <span className="text-[11px] uppercase tracking-[0.12em] text-[#71717A]">
            {isOvertime ? 'Overtime' : status}
          </span>
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className={`h-full rounded-full transition-all duration-200 ${
              isOvertime ? 'bg-amber-400' : 'bg-[#C8FF3E]'
            }`}
            style={{ width: `${Math.min(100, fraction * 100)}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className={`font-mono text-6xl sm:text-7xl md:text-8xl font-semibold tracking-[-0.04em] tabular-nums leading-none transition-colors duration-200 ${
          isOvertime
            ? 'text-amber-400'
            : status === 'running'
              ? 'text-[#F4F4F5]'
              : 'text-[#A1A1AA]'
        }`}
      >
        {displayClock}
      </div>
      <div className="flex items-center gap-2.5 text-xs uppercase tracking-[0.14em] text-[#71717A]">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isOvertime
              ? 'bg-amber-400 animate-pulse-soft'
              : status === 'running'
                ? 'bg-[#C8FF3E] animate-pulse-soft'
                : status === 'paused'
                  ? 'bg-amber-400/80'
                  : 'bg-[#52525B]'
          }`}
        />
        <span>
          {isOvertime
            ? 'Past estimate — wrap up when ready'
            : status === 'running'
              ? 'Focus session active'
              : status === 'paused'
                ? 'Paused'
                : 'Ready to begin'}
        </span>
      </div>
      <div className="h-1 w-full max-w-md overflow-hidden rounded-full bg-white/[0.07]">
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            isOvertime ? 'bg-amber-400' : 'bg-[#C8FF3E]'
          }`}
          style={{ width: `${Math.min(100, fraction * 100)}%` }}
        />
      </div>
    </div>
  );
}
