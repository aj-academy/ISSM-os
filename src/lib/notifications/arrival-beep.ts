/**
 * In-app notification arrival sound.
 * Spaceline-style motif (Samsung Galaxy–inspired): bright ascending chime, played twice.
 */
export const NOTIFICATION_ARRIVAL_BEEP_COUNT = 2;

/** One Spaceline motif length (seconds). */
export const NOTIFICATION_SPACELINE_MOTIF_SECONDS = 0.95;

/** Gap between the two motif plays. */
export const NOTIFICATION_SPACELINE_REPEAT_GAP_SECONDS = 0.22;

/** Total theme length for one arriving notification (motif × 2 + gap). */
export const NOTIFICATION_RING_SECONDS =
  NOTIFICATION_ARRIVAL_BEEP_COUNT * NOTIFICATION_SPACELINE_MOTIF_SECONDS +
  (NOTIFICATION_ARRIVAL_BEEP_COUNT - 1) * NOTIFICATION_SPACELINE_REPEAT_GAP_SECONDS;

/**
 * Spaceline-inspired bright ascending chime.
 * C6 → E6 → G6 → C7 with a soft trailing G6.
 */
const SPACELINE_NOTES_HZ = [1046.5, 1318.51, 1567.98, 2093.0, 1567.98] as const;
const NOTE_SECONDS = 0.16;
const NOTE_STEP_SECONDS = 0.15;
const PEAK_GAIN = 0.13;
const TRAIL_GAIN_SCALE = 0.4;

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

function playSpacelineNote(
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

  // Bright digital chime character (Spaceline-like).
  fundamental.type = "sine";
  softHarmonic.type = "triangle";
  fundamental.frequency.setValueAtTime(frequency, when);
  softHarmonic.frequency.setValueAtTime(frequency * 2, when);

  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(peakGain, when + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  harmonicGain.gain.setValueAtTime(0.0001, when);
  harmonicGain.gain.exponentialRampToValueAtTime(peakGain * 0.22, when + 0.025);
  harmonicGain.gain.exponentialRampToValueAtTime(0.0001, when + duration * 0.85);

  fundamental.connect(gain);
  softHarmonic.connect(harmonicGain);
  gain.connect(ctx.destination);
  harmonicGain.connect(ctx.destination);

  fundamental.start(when);
  softHarmonic.start(when);
  fundamental.stop(when + duration + 0.02);
  softHarmonic.stop(when + duration + 0.02);
}

/** One Spaceline motif starting at `start`. */
function scheduleSpacelineMotif(ctx: AudioContext, start: number) {
  SPACELINE_NOTES_HZ.forEach((frequency, index) => {
    const when = start + index * NOTE_STEP_SECONDS;
    if (when - start > NOTIFICATION_SPACELINE_MOTIF_SECONDS) return;
    const isTrail = index === SPACELINE_NOTES_HZ.length - 1;
    playSpacelineNote(
      ctx,
      frequency,
      when,
      NOTE_SECONDS,
      isTrail ? PEAK_GAIN * TRAIL_GAIN_SCALE : PEAK_GAIN,
    );
  });
}

/** Spaceline motif twice for a single notification. Later arrivals wait so themes do not overlap. */
export function playNotificationArrivalBeeps(): void {
  const ctx = audioContext();
  if (!ctx) return;
  queue = queue
    .then(async () => {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      if (ctx.state !== "running") return;
      const firstStart = ctx.currentTime + 0.03;
      for (let play = 0; play < NOTIFICATION_ARRIVAL_BEEP_COUNT; play += 1) {
        const start =
          firstStart +
          play * (NOTIFICATION_SPACELINE_MOTIF_SECONDS + NOTIFICATION_SPACELINE_REPEAT_GAP_SECONDS);
        scheduleSpacelineMotif(ctx, start);
      }
      await new Promise((resolve) => {
        window.setTimeout(resolve, NOTIFICATION_RING_SECONDS * 1000 + 120);
      });
    })
    .catch(() => undefined);
}
