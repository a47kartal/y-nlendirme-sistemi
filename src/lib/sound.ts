let audioCtx: AudioContext | null = null;
let listenersBound = false;

function getAudioContextClass(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function ensureAudioContext(): AudioContext | null {
  const Ctor = getAudioContextClass();
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  return audioCtx;
}

export function unlockAudioContext(): void {
  try {
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context errors
  }
}

if (typeof window !== 'undefined' && !listenersBound) {
  listenersBound = true;
  const onGesture = () => {
    unlockAudioContext();
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
}

function scheduleChime(ctx: AudioContext): void {
  const now = ctx.currentTime;
  // Two-tone crisp institutional chime (C6 -> E6)
  const tones = [
    { freq: 1046.5, start: 0, duration: 0.16 },
    { freq: 1318.5, start: 0.12, duration: 0.24 },
  ];

  tones.forEach(({ freq, start, duration }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + start);

    gain.gain.setValueAtTime(0.001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.22, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now + start);
    osc.stop(now + start + duration + 0.02);
  });
}

export function playNotificationChime(): void {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          scheduleChime(ctx);
        })
        .catch(() => {
          // Autoplay blocked before user gesture
        });
      return;
    }

    scheduleChime(ctx);
  } catch {
    // Audio playback blocked by browser autoplay policy before user gesture
  }
}
