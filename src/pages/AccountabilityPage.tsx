import { useState } from 'react';
import { Check, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { isPendingReviewStatus, statusLabel } from '../lib/accountabilityEngine';
import { formatTime12h } from '../lib/executionEngine';
import type { Commitment, EvidenceRecord } from '../lib/types';

interface AccountabilityPageProps {
  evidence: EvidenceRecord[];
  commitments: Commitment[];
  onReviewEvidence: (evidenceId: string, decision: 'verified' | 'rejected', reason: string) => void;
  onOpenCommitment: (commitmentId: string) => void;
}

type Tab = 'awaiting' | 'verified' | 'rejected' | 'missed' | 'all';

function formatStamp(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function AccountabilityPage({
  evidence,
  commitments,
  onReviewEvidence,
  onOpenCommitment,
}: AccountabilityPageProps) {
  const [tab, setTab] = useState<Tab>('awaiting');
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const awaiting = evidence.filter((e) => isPendingReviewStatus(e.status));
  const verified = evidence.filter(
    (e) => e.status === 'verified' || e.status === 'self_confirmed'
  );
  const rejected = evidence.filter((e) => e.status === 'rejected');
  const missed = commitments.filter((c) => c.status === 'missed');

  const visible =
    tab === 'awaiting'
      ? awaiting
      : tab === 'verified'
        ? verified
        : tab === 'rejected'
          ? rejected
          : evidence;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-28 lg:pb-16 animate-fade-in">
      <header className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em]">Accountability</h1>
        <p className="mt-1 text-sm text-[#A1A1AA]">
          Evidence statuses are tracked separately from completion — photos never auto-verify.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-1.5 mb-6">
        {(
          [
            { id: 'awaiting', label: `Awaiting (${awaiting.length})` },
            { id: 'verified', label: `Verified (${verified.length})` },
            { id: 'rejected', label: `Rejected (${rejected.length})` },
            { id: 'missed', label: `Missed (${missed.length})` },
            { id: 'all', label: `All (${evidence.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-white/[0.1] text-[#F4F4F5]'
                : 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.04]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'missed' ? (
        missed.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.08] px-6 py-12 text-center">
            <ShieldCheck className="h-6 w-6 text-[#C8FF3E] mx-auto mb-2" />
            <p className="text-sm text-[#A1A1AA]">No missed commitments.</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {missed.map((c) => (
              <li
                key={c.id}
                className="rounded-2xl bg-[#1B1414] border border-red-500/20 p-4 flex items-center justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-medium text-[#F4F4F5]">{c.title}</p>
                  <p className="mt-1 text-xs text-red-300/80 tabular-nums">
                    {c.date} · {formatTime12h(c.scheduledStart)}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => onOpenCommitment(c.id)}>
                  Recover
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.08] px-6 py-12 text-center">
          <p className="text-sm text-[#A1A1AA]">No evidence records in this tab yet.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visible.map((ev) => (
            <li
              key={ev.id}
              className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-[15px] font-medium text-[#F4F4F5]">
                    {ev.goalTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    {ev.type.replace(/_/g, ' ')} · {formatStamp(ev.submittedAt)}
                  </p>
                </div>
                <span
                  className={`self-start px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                    ev.status === 'verified'
                      ? 'bg-[#C8FF3E]/15 text-[#C8FF3E]'
                      : ev.status === 'self_confirmed'
                        ? 'bg-emerald-400/15 text-emerald-300'
                        : ev.status === 'rejected'
                          ? 'bg-red-500/15 text-red-300'
                          : 'bg-sky-400/15 text-sky-300'
                  }`}
                >
                  {statusLabel(ev.status)}
                </span>
              </div>

              {(ev.type === 'camera_photo' || ev.type === 'uploaded_photo') && (
                <p className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/[0.05] text-[#A1A1AA]">
                  Original image discarded · metadata only
                </p>
              )}
              {ev.aiFeedback && (
                <div className="rounded-xl bg-[#09090B]/70 border border-white/[0.07] px-3 py-2 text-xs space-y-0.5">
                  <p className="text-[#F4F4F5] font-medium">
                    Vision check: <span className="capitalize text-[#C8FF3E]">{ev.aiFeedback.outcome}</span>
                    {ev.aiFeedback.confidence > 0 ? ` (${Math.round(ev.aiFeedback.confidence * 100)}%)` : ''}
                  </p>
                  <p className="text-[#A1A1AA]">{ev.aiFeedback.feedback}</p>
                </div>
              )}
              {ev.note && <p className="text-xs text-[#A1A1AA]">{ev.note}</p>}
              {ev.reviewReason && <p className="text-[11px] text-[#71717A]">{ev.reviewReason}</p>}

              {isPendingReviewStatus(ev.status) && (
                <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={reasons[ev.id] ?? ''}
                    onChange={(e) => setReasons((prev) => ({ ...prev, [ev.id]: e.target.value }))}
                    placeholder="Optional note or rejection reason…"
                    className="flex-1 h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      className="flex-1 sm:flex-none h-9"
                      onClick={() => onReviewEvidence(ev.id, 'verified', reasons[ev.id] ?? '')}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Verify
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      className="flex-1 sm:flex-none h-9"
                      onClick={() => onReviewEvidence(ev.id, 'rejected', reasons[ev.id] ?? '')}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
