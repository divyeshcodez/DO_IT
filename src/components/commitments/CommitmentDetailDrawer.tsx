import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BellOff,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { TimerDisplay } from '../ui/TimerDisplay';
import {
  isCompletedStatus,
  statusLabel,
  verificationLabel,
} from '../../lib/accountabilityEngine';
import { formatDurationMs, formatTime12h, getRemainingMs } from '../../lib/executionEngine';
import {
  compressDataUrl,
  compressImageFile,
  type CompressedEvidenceImage,
} from '../../lib/imageCompression';
import type {
  AccountabilityStatus,
  Commitment,
  EvidenceRecord,
  EvidenceType,
  ExecutionSession,
} from '../../lib/types';

interface CommitmentDetailDrawerProps {
  commitment: Commitment;
  evidenceList: EvidenceRecord[];
  execution: ExecutionSession;
  elapsedMs: number;
  remainingMs: number;
  overtimeMs: number;
  timerFraction: number;
  defaultSnoozeMinutes: number;
  onClose: () => void;
  onStartFocus: (commitmentId: string) => void;
  onPauseFocus: () => void;
  onResetFocus: (commitmentId: string) => void;
  onSubmitSelf: (commitmentId: string, note: string) => void;
  onSubmitTimer: (commitmentId: string, note: string) => void;
  onSubmitMedia: (
    commitmentId: string,
    type: Extract<EvidenceType, 'camera_photo' | 'uploaded_photo'>,
    imageBase64: string,
    note: string,
    meta: { name?: string; mimeType?: string; sizeBytes?: number } | null
  ) => Promise<void> | void;
  onReviewEvidence: (evidenceId: string, decision: 'verified' | 'rejected', reason: string) => void;
  onSnooze: (commitmentId: string, minutes: number) => void;
  onReschedule: (commitmentId: string, newStartHHMM: string) => void;
  onDelete: (commitmentId: string) => void;
}

const STATUS_BADGE: Record<AccountabilityStatus, string> = {
  pending: 'bg-white/[0.06] text-[#A1A1AA] border-white/[0.1]',
  in_progress: 'bg-[#C8FF3E]/15 text-[#C8FF3E] border-[#C8FF3E]/30',
  submitted: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
  awaiting_verification: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
  verified: 'bg-[#C8FF3E]/15 text-[#C8FF3E] border-[#C8FF3E]/35',
  self_confirmed: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  rejected: 'bg-red-500/15 text-red-300 border-red-500/30',
  missed: 'bg-red-500/15 text-red-300 border-red-500/30',
};

export function CommitmentDetailDrawer({
  commitment,
  evidenceList,
  execution,
  elapsedMs,
  remainingMs,
  overtimeMs,
  timerFraction,
  defaultSnoozeMinutes,
  onClose,
  onStartFocus,
  onPauseFocus,
  onResetFocus,
  onSubmitSelf,
  onSubmitTimer,
  onSubmitMedia,
  onReviewEvidence,
  onSnooze,
  onReschedule,
  onDelete,
}: CommitmentDetailDrawerProps) {
  const [note, setNote] = useState('');
  const [rescheduleDraft, setRescheduleDraft] = useState(commitment.scheduledStart);
  const [rejectReason, setRejectReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Camera state — ONLY activated on explicit button click
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedImage, setCapturedImage] = useState<CompressedEvidenceImage | null>(null);
  const [uploadedImage, setUploadedImage] = useState<CompressedEvidenceImage | null>(null);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  async function handleEnableCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API unavailable here. Use Photo Upload instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setCameraError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission denied. Enable camera access in site settings or upload a photo.'
          : 'Could not access the camera. Try Photo Upload instead.'
      );
    }
  }

  async function handleSnapshot() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, video.videoWidth);
    canvas.height = Math.max(1, video.videoHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const raw = canvas.toDataURL('image/jpeg', 0.8);
    stopCamera();
    try {
      setCapturedImage(await compressDataUrl(raw));
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Failed to compress snapshot.');
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setUploadedImage(compressed);
      setUploadedName(file.name);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Invalid image file.');
    }
  }

  const isThisTimerActive = execution.commitmentId === commitment.id;
  const activeElapsed = isThisTimerActive ? elapsedMs : commitment.focusElapsedMs;
  const targetMs = Math.max(1, commitment.durationMinutes) * 60 * 1000;
  const displayRemaining = isThisTimerActive
    ? remainingMs
    : getRemainingMs({
        status: 'paused',
        commitmentId: commitment.id,
        goalId: commitment.goalId,
        startedAt: null,
        accumulatedMs: commitment.focusElapsedMs,
        targetDurationMs: targetMs,
      });
  const displayFraction = isThisTimerActive ? timerFraction : Math.min(1, activeElapsed / targetMs);
  const meetsTimerPolicy = activeElapsed >= targetMs * 0.9;
  const completed = isCompletedStatus(commitment.status);
  const myEvidence = evidenceList.filter((e) => e.commitmentId === commitment.id);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[2px]">
      <div
        className="hidden sm:block flex-1"
        onClick={() => {
          stopCamera();
          onClose();
        }}
        aria-hidden="true"
      />
      {/* Full-screen execution mode on mobile, sleek slide-over panel on desktop */}
      <aside
        role="dialog"
        aria-label={commitment.title}
        className="w-full sm:max-w-lg h-full bg-[#101013] text-[#F4F4F5] sm:border-l border-white/[0.09] flex flex-col shadow-2xl safe-top safe-bottom animate-fade-in"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${STATUS_BADGE[commitment.status]}`}
              >
                {statusLabel(commitment.status)}
              </span>
              <span className="text-[11px] text-[#71717A] tabular-nums">
                {formatTime12h(commitment.scheduledStart)} – {formatTime12h(commitment.scheduledEnd)}
              </span>
            </div>
            <h2 className="text-lg font-semibold leading-snug">{commitment.title}</h2>
            {commitment.description && (
              <p className="mt-1 text-xs text-[#A1A1AA]">{commitment.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close commitment detail"
            className="p-2 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          <div className="rounded-xl bg-[#18181B] border border-white/[0.07] p-3.5 flex items-start gap-3">
            <ShieldCheck className="h-4 w-4 text-[#C8FF3E] shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <p className="font-medium text-[#F4F4F5]">
                Policy: {verificationLabel(commitment.verificationMethod)}
              </p>
              <p className="mt-1 text-[#71717A]">{commitment.verificationPrompt}</p>
            </div>
          </div>

          {completed ? (
            <div className="rounded-2xl bg-[#C8FF3E]/[0.08] border border-[#C8FF3E]/25 p-5 text-center">
              <CheckCircle2 className="h-8 w-8 text-[#C8FF3E] mx-auto mb-2" />
              <p className="text-sm font-semibold">{statusLabel(commitment.status)}</p>
              {commitment.completedAt && (
                <p className="text-xs text-[#A1A1AA] mt-1">
                  Recorded at{' '}
                  {new Date(commitment.completedAt).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-[#18181B] border border-white/[0.08] p-4 space-y-4">
              {commitment.verificationMethod === 'self' && (
                <>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    placeholder="Optional reflection note…"
                    className="w-full rounded-xl bg-[#09090B] border border-white/10 px-3 py-2.5 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:outline-none focus:border-[#C8FF3E]/50 resize-none"
                  />
                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full"
                    onClick={() => {
                      onSubmitSelf(commitment.id, note);
                      setNote('');
                    }}
                  >
                    <Check className="h-4 w-4" />
                    Self-confirm completed
                  </Button>
                </>
              )}

              {commitment.verificationMethod === 'timer' && (
                <>
                  <TimerDisplay
                    remainingMs={displayRemaining}
                    overtimeMs={isThisTimerActive ? overtimeMs : 0}
                    fraction={displayFraction}
                    status={
                      isThisTimerActive
                        ? execution.status
                        : activeElapsed > 0
                          ? 'paused'
                          : 'ready'
                    }
                    size="popup"
                  />
                  <div className="flex items-center gap-2">
                    {isThisTimerActive && execution.status === 'running' ? (
                      <Button variant="secondary" size="lg" className="flex-1" onClick={onPauseFocus}>
                        <Pause className="h-4 w-4" />
                        Pause
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        size="lg"
                        className="flex-1"
                        onClick={() => onStartFocus(commitment.id)}
                      >
                        <Play className="h-4 w-4 fill-current" />
                        {activeElapsed > 0 ? 'Resume Focus' : 'Start Focus'}
                      </Button>
                    )}
                    {activeElapsed > 0 && (
                      <Button
                        variant="ghost"
                        size="lg"
                        onClick={() => onResetFocus(commitment.id)}
                        aria-label="Reset timer"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    placeholder="What did you accomplish?"
                    className="w-full rounded-xl bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-[#F4F4F5] resize-none"
                  />
                  <Button
                    variant={meetsTimerPolicy ? 'primary' : 'secondary'}
                    size="md"
                    className="w-full"
                    disabled={activeElapsed < 5000}
                    onClick={() => {
                      onSubmitTimer(commitment.id, note);
                      setNote('');
                    }}
                  >
                    {meetsTimerPolicy
                      ? 'Submit & verify session'
                      : `Submit early (${formatDurationMs(activeElapsed)} / ${commitment.durationMinutes}m) — awaiting verification`}
                  </Button>
                </>
              )}

              {commitment.verificationMethod === 'camera' && (
                <div className="space-y-3">
                  {cameraError && (
                    <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                      {cameraError}
                    </p>
                  )}
                  {!cameraActive && !capturedImage && (
                    <div className="rounded-xl border border-dashed border-white/15 p-5 text-center space-y-3">
                      <Camera className="h-6 w-6 text-[#A1A1AA] mx-auto" />
                      <p className="text-xs text-[#A1A1AA]">
                        Explicit consent required. Captures one compressed snapshot, checks it temporarily, and discards it immediately — never stored permanently.
                      </p>
                      <Button variant="primary" size="lg" className="w-full" onClick={handleEnableCamera}>
                        <Camera className="h-4 w-4" />
                        Enable Camera & Capture
                      </Button>
                    </div>
                  )}
                  {cameraActive && (
                    <div className="space-y-2.5">
                      <div className="overflow-hidden rounded-xl bg-black border border-white/10">
                        <video ref={videoRef} playsInline muted className="w-full max-h-72 object-cover" />
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="primary" size="lg" className="flex-1" onClick={() => void handleSnapshot()}>
                          Capture Photo
                        </Button>
                        <Button variant="ghost" size="lg" onClick={stopCamera}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                  {capturedImage && (
                    <div className="space-y-2.5">
                      <img
                        src={capturedImage.previewUrl}
                        alt="Temporary snapshot preview"
                        className="w-full max-h-72 object-cover rounded-xl border border-white/10"
                      />
                      <p className="text-[11px] text-[#71717A]">
                        Compressed to {Math.round(capturedImage.sizeBytes / 1024)} KB · Discarded immediately after check.
                      </p>
                      <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={2}
                        placeholder="Describe what this photo shows…"
                        className="w-full rounded-xl bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-[#F4F4F5] resize-none"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          variant="primary"
                          size="lg"
                          className="flex-1"
                          disabled={submitting}
                          onClick={async () => {
                            setSubmitting(true);
                            await onSubmitMedia(commitment.id, 'camera_photo', capturedImage.base64Data, note, {
                              mimeType: capturedImage.mimeType,
                              sizeBytes: capturedImage.sizeBytes,
                            });
                            setSubmitting(false);
                            setCapturedImage(null);
                            setNote('');
                          }}
                        >
                          {submitting ? 'Checking & discarding…' : 'Verify & discard image'}
                        </Button>
                        <Button variant="ghost" size="lg" onClick={() => setCapturedImage(null)}>
                          Retake
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(commitment.verificationMethod === 'upload' ||
                commitment.verificationMethod === 'ai_future') && (
                <div className="space-y-3">
                  {commitment.verificationMethod === 'ai_future' && (
                    <div className="flex items-start gap-2 rounded-lg bg-amber-400/10 border border-amber-400/20 px-3 py-2 text-[11px] text-amber-200">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>AI verification is not connected yet. Photos enter manual review.</span>
                    </div>
                  )}
                  {uploadError && (
                    <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                      {uploadError}
                    </p>
                  )}
                  {!uploadedImage ? (
                    <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 p-6 text-center hover:border-[#C8FF3E]/40 transition-colors cursor-pointer">
                      <Upload className="h-6 w-6 text-[#A1A1AA] mb-2" />
                      <span className="text-xs font-medium text-[#F4F4F5]">Choose photo or screenshot</span>
                      <span className="text-[11px] text-[#71717A] mt-1">
                        JPG, PNG, WebP · Compressed &amp; discarded after verification (zero permanent storage)
                      </span>
                      <input type="file" accept="image/*" onChange={(e) => void handleFileUpload(e)} className="sr-only" />
                    </label>
                  ) : (
                    <div className="space-y-2.5">
                      <img
                        src={uploadedImage.previewUrl}
                        alt="Temporary upload preview"
                        className="w-full max-h-72 object-cover rounded-xl border border-white/10"
                      />
                      <p className="text-[11px] text-[#71717A]">
                        Compressed to {Math.round(uploadedImage.sizeBytes / 1024)} KB · Never stored in Firestore or Cloud Storage.
                      </p>
                      <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={2}
                        placeholder="Explain how this supports completion…"
                        className="w-full rounded-xl bg-[#09090B] border border-white/10 px-3 py-2 text-xs text-[#F4F4F5] resize-none"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          variant="primary"
                          size="lg"
                          className="flex-1"
                          disabled={submitting}
                          onClick={async () => {
                            setSubmitting(true);
                            await onSubmitMedia(
                              commitment.id,
                              'uploaded_photo',
                              uploadedImage.base64Data,
                              note,
                              {
                                name: uploadedName ?? undefined,
                                mimeType: uploadedImage.mimeType,
                                sizeBytes: uploadedImage.sizeBytes,
                              }
                            );
                            setSubmitting(false);
                            setUploadedImage(null);
                            setUploadedName(null);
                            setNote('');
                          }}
                        >
                          {submitting ? 'Checking & discarding…' : 'Verify & discard image'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="lg"
                          onClick={() => {
                            setUploadedImage(null);
                            setUploadedName(null);
                          }}
                        >
                          Replace
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Evidence records */}
          {myEvidence.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#71717A]">
                Evidence ({myEvidence.length})
              </h3>
              {myEvidence.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl bg-[#18181B] border border-white/[0.08] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium capitalize">{ev.type.replace(/_/g, ' ')}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${STATUS_BADGE[ev.status]}`}
                    >
                      {statusLabel(ev.status)}
                    </span>
                  </div>
                  {(ev.type === 'camera_photo' || ev.type === 'uploaded_photo') && (
                    <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                      Original image discarded · metadata only
                    </p>
                  )}
                  {ev.aiFeedback && (
                    <p className="text-xs text-[#C8FF3E]/90">
                      AI check ({ev.aiFeedback.outcome}): {ev.aiFeedback.feedback}
                    </p>
                  )}
                  {ev.note && <p className="text-xs text-[#A1A1AA]">{ev.note}</p>}
                  {ev.reviewReason && <p className="text-[11px] text-[#71717A]">{ev.reviewReason}</p>}
                  {ev.status === 'awaiting_verification' && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Optional note or rejection reason…"
                        className="w-full h-9 rounded-lg bg-[#09090B] border border-white/10 px-3 text-xs text-[#F4F4F5]"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          className="flex-1 h-9"
                          onClick={() => {
                            onReviewEvidence(ev.id, 'verified', rejectReason);
                            setRejectReason('');
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Verify
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          className="flex-1 h-9"
                          onClick={() => {
                            onReviewEvidence(ev.id, 'rejected', rejectReason);
                            setRejectReason('');
                          }}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Snooze & Reschedule */}
          {!completed && (
            <div className="rounded-xl bg-[#18181B]/60 border border-white/[0.06] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA]">
                  <BellOff className="h-3.5 w-3.5 text-[#71717A]" />
                  Snooze
                </span>
                <div className="flex items-center gap-1.5">
                  {[5, defaultSnoozeMinutes, 30]
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => onSnooze(commitment.id, mins)}
                        className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs tabular-nums cursor-pointer"
                      >
                        +{mins}m
                      </button>
                    ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.05]">
                <span className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA]">
                  <Clock className="h-3.5 w-3.5 text-[#71717A]" />
                  Reschedule
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={rescheduleDraft}
                    onChange={(e) => setRescheduleDraft(e.target.value)}
                    className="h-8 rounded-lg bg-[#09090B] border border-white/10 px-2 text-xs text-[#F4F4F5]"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onReschedule(commitment.id, rescheduleDraft)}
                  >
                    Move
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-white/[0.08] flex items-center justify-between">
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              stopCamera();
              onDelete(commitment.id);
              onClose();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove
          </Button>
          <span className="text-[11px] text-[#52525B]">Snoozed {commitment.snoozeCount}×</span>
        </div>
      </aside>
    </div>
  );
}
