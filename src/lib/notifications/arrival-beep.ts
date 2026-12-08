/**
 * In-app message notification theme.
 * Soft melodic motif (not a beep, not a phone ring) lasting about three seconds.
 */
export const NOTIFICATION_ARRIVAL_BEEP_COUNT = 2;

/** Total theme length for one arriving notification. */
export const NOTIFICATION_RING_SECONDS = 3;

/**
 * Message theme: warm ascending thirds with a soft echo.
 * C5 → E5 → G5 → C6 (Hz), then a quiet echo of G5 → E5.
 */
const THEME_NOTES_HZ = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25] as const;
const NOTE_SECONDS = 0.28;
const NOTE_STEP_SECONDS = 0.34;
const PEAK_GAIN = 0.12;
const ECHO_GAIN_SCALE = 0.45;

let sharedContext: AudioContext | null = null;
let queue: Promise<void> = Promise.resolve();

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext;
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === "closed") {
    sharedContext = new Ctor();
  }
  return sharedContext;
}

function playThemeNote(
  ctx: AudioContext,
  frequency: number,
  when: number,
  duration: number,
  peakGain: number,
) {
  const fundamental = ctx.createOscillator();
  const softHarmonic = ctx.createOscillator();
  const gain = ctx.createGain();
  const harmonicGain = ctx.createGain();

  fundamental.type = "sine";
  softHarmonic.type = "triangle";
  fundamental.frequency.setValueAtTime(frequency, when);
  softHarmonic.frequency.setValueAtTime(frequency * 2, when);

  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(peakGain, when + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  harmonicGain.gain.setValueAtTime(0.0001, when);
  harmonicGain.gain.exponentialRampToValueAtTime(peakGain * 0.18, when + 0.05);
  harmonicGain.gain.exponentialRampToValueAtTime(0.0001, when + duration * 0.9);

  fundamental.connect(gain);
  softHarmonic.connect(harmonicGain);
  gain.connect(ctx.destination);
  harmonicGain.connect(ctx.destination);

  fundamental.start(when);
  softHarmonic.start(when);
  fundamental.stop(when + duration + 0.03);
  softHarmonic.stop(when + duration + 0.03);
}

/** Soft melodic message theme across the notification window. */
function scheduleMessageTheme(ctx: AudioContext) {
  const start = ctx.currentTime + 0.03;
  THEME_NOTES_HZ.forEach((frequency, index) => {
    const when = start + index * NOTE_STEP_SECONDS;
    if (when - start > NOTIFICATION_RING_SECONDS) return;
    const isEcho = index >= 4;
    playThemeNote(
      ctx,
      frequency,
      when,
      NOTE_SECONDS,
      isEcho ? PEAK_GAIN * ECHO_GAIN_SCALE : PEAK_GAIN,
    );
  });
}

/** Melodic message notification theme (~3s). Later arrivals wait so themes do not overlap. */
export function playNotificationArrivalBeeps(): void {
  const ctx = audioContext();
  if (!ctx) return;
  queue = queue
    .then(async () => {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      if (ctx.state !== "running") return;
      scheduleMessageTheme(ctx);
      await new Promise((resolve) => {
        window.setTimeout(resolve, NOTIFICATION_RING_SECONDS * 1000 + 120);
      });
    })
    .catch(() => undefined);
}
