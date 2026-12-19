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

export const NOTIFICATION_SOUND_MUTE_STORAGE_KEY = "issm.notifications.soundMuted";
export const NOTIFICATION_SOUND_MUTE_EVENT = "issm-notification-sound-mute";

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
let masterGain: GainNode | null = null;
let queue: Promise<void> = Promise.resolve();
let playGeneration = 0;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext;
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === "closed") {
    sharedContext = new Ctor();
    masterGain = null;
  }
  return sharedContext;
}

function destinationGain(ctx: AudioContext): GainNode {
  if (!masterGain || masterGain.context !== ctx) {
    masterGain = ctx.createGain();
    masterGain.gain.value = 1;
    masterGain.connect(ctx.destination);
  }
  return masterGain;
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
  const output = destinationGain(ctx);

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
  gain.connect(output);
  harmonicGain.connect(output);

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

export function isNotificationSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(NOTIFICATION_SOUND_MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function emitMuteChange(muted: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(NOTIFICATION_SOUND_MUTE_EVENT, { detail: { muted } }),
  );
}

/** Stop any in-flight Spaceline playback immediately. */
export function stopNotificationArrivalBeeps(): void {
  playGeneration += 1;
  queue = Promise.resolve();
  if (masterGain) {
    try {
      masterGain.gain.cancelScheduledValues(0);
      masterGain.gain.value = 0;
    } catch {
      // ignore
    }
  }
  if (sharedContext && sharedContext.state !== "closed") {
    void sharedContext.close().catch(() => undefined);
  }
  sharedContext = null;
  masterGain = null;
}

export function setNotificationSoundMuted(muted: boolean): void {
  if (typeof window !== "undefined") {
    try {
      if (muted) {
        window.localStorage.setItem(NOTIFICATION_SOUND_MUTE_STORAGE_KEY, "1");
      } else {
        window.localStorage.removeItem(NOTIFICATION_SOUND_MUTE_STORAGE_KEY);
      }
    } catch {
      // ignore quota / private mode
    }
  }
  if (muted) stopNotificationArrivalBeeps();
  emitMuteChange(muted);
}

/** Toggle mute. Returns the new muted state. */
export function toggleNotificationSoundMuted(): boolean {
  const next = !isNotificationSoundMuted();
  setNotificationSoundMuted(next);
  return next;
}

/**
 * Spaceline motif twice for a single notification. Later arrivals wait so themes do not overlap.
 * Skipped when muted unless `{ force: true }` (settings demo while testing).
 */
export function playNotificationArrivalBeeps(options?: { force?: boolean }): void {
  if (!options?.force && isNotificationSoundMuted()) return;
  const ctx = audioContext();
  if (!ctx) return;
  const generation = playGeneration;
  if (masterGain) {
    try {
      masterGain.gain.value = 1;
    } catch {
      // ignore
    }
  }
  queue = queue
    .then(async () => {
      if (generation !== playGeneration) return;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      if (generation !== playGeneration) return;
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
