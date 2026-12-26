/**
 * Subtle synthesized Web Audio cues — zero audio asset dependencies.
 * Respects user preference and fails silently if autoplay is blocked.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(frequency: number, durationSec: number, gainPeak = 0.06, delaySec = 0) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, ctx.currentTime + delaySec);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + delaySec);
  gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + delaySec + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delaySec + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + delaySec);
  osc.stop(ctx.currentTime + delaySec + durationSec + 0.02);
}

export function playTimerCompleteChime(): void {
  try {
    playTone(587.33, 0.35, 0.06, 0);    // D5
    playTone(880, 0.45, 0.055, 0.16);   // A5
  } catch {
    // Ignore audio errors
  }
}

export function playStepCompleteChime(): void {
  try {
    playTone(523.25, 0.22, 0.05, 0);    // C5
    playTone(659.25, 0.24, 0.05, 0.09); // E5
    playTone(783.99, 0.38, 0.055, 0.18);// G5
  } catch {
    // Ignore audio errors
  }
}
