// Procedural Web Audio sci-fi sound cues + Browser Notifications helper

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(freq: number, duration: number, type: OscillatorType, gainVal: number, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playChime(kind: 'build' | 'fleet' | 'alert' | 'chat'): void {
  try {
    if (kind === 'build') {
      tone(523.25, 0.14, 'sine', 0.08, 0);
      tone(659.25, 0.18, 'sine', 0.08, 0.11);
    } else if (kind === 'fleet') {
      tone(440, 0.12, 'triangle', 0.07, 0);
      tone(587.33, 0.2, 'triangle', 0.06, 0.1);
    } else if (kind === 'alert') {
      tone(320, 0.18, 'sawtooth', 0.06, 0);
      tone(240, 0.22, 'sawtooth', 0.06, 0.18);
      tone(320, 0.18, 'sawtooth', 0.06, 0.38);
    } else if (kind === 'chat') {
      tone(740, 0.08, 'sine', 0.04, 0);
    }
  } catch {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}

export function sendBrowserNotification(title: string, body?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body: body ?? 'OGameX Command Alert',
        icon: '/assets/planets/slot_6.webp',
      });
    } catch {
      // ignore
    }
  }
}
