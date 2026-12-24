// Lightweight Web Audio shop counter reception chime for incoming customer orders

let sharedCtx: AudioContext | null = null;
let audioPrimed = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

export function primeNotificationAudio(): () => void {
  if (typeof window === 'undefined' || audioPrimed) return () => {};
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    audioPrimed = true;
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('touchstart', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('touchstart', unlock, true);
  window.addEventListener('keydown', unlock, true);
  return () => {
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('touchstart', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
}

function scheduleBellTone(
  ctx: AudioContext,
  startAt: number,
  freqHz: number,
  durationSec: number,
  peakGain: number,
): void {
  const fundamental = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  fundamental.type = 'sine';
  fundamental.frequency.setValueAtTime(freqHz, startAt);

  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(freqHz * 2, startAt);

  overtoneGain.gain.setValueAtTime(0.28, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  fundamental.connect(gain);
  overtone.connect(overtoneGain);
  overtoneGain.connect(gain);
  gain.connect(ctx.destination);

  fundamental.start(startAt);
  overtone.start(startAt);
  fundamental.stop(startAt + durationSec + 0.02);
  overtone.stop(startAt + durationSec + 0.02);
}

export async function playIncomingOrderBell(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([70, 50, 110]);
    }
  } catch {
    // ignore unsupported vibrate restrictions
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime + 0.02;
    // Two warm shop service-bell chimes (A5 -> D6)
    scheduleBellTone(ctx, now, 880, 0.36, 0.2);
    scheduleBellTone(ctx, now + 0.15, 1174.66, 0.58, 0.22);
  } catch {
    // Browser autoplay policy blocked before user gesture; ignore gracefully
  }
}
