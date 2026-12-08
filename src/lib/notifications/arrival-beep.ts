/** One arriving notification plays this many tones. */
export const NOTIFICATION_ARRIVAL_BEEP_COUNT = 2;

/** Soft two-note chime (G5 → C6), clearer than a flat beep. */
const CHIME_FREQUENCIES_HZ = [784, 1046.5] as const;
const NOTE_SECONDS = 0.22;
const NOTE_GAP_SECONDS = 0.12;
const PEAK_GAIN = 0.11;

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

function playTone(ctx: AudioContext, frequency: number, when: number) {
  const oscillator = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(frequency, when);
  overtone.type = "sine";
  overtone.frequency.setValueAtTime(frequency * 2, when);

  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, when + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + NOTE_SECONDS);

  overtoneGain.gain.setValueAtTime(0.0001, when);
  overtoneGain.gain.exponentialRampToValueAtTime(PEAK_GAIN * 0.22, when + 0.02);
  overtoneGain.gain.exponentialRampToValueAtTime(0.0001, when + NOTE_SECONDS * 0.85);

  oscillator.connect(gain);
  overtone.connect(overtoneGain);
  gain.connect(ctx.destination);
  overtoneGain.connect(ctx.destination);

  oscillator.start(when);
  overtone.start(when);
  oscillator.stop(when + NOTE_SECONDS + 0.03);
  overtone.stop(when + NOTE_SECONDS + 0.03);
}

function scheduleChime(ctx: AudioContext) {
  const start = ctx.currentTime + 0.02;
  for (let index = 0; index < NOTIFICATION_ARRIVAL_BEEP_COUNT; index += 1) {
    const frequency = CHIME_FREQUENCIES_HZ[index] ?? CHIME_FREQUENCIES_HZ[0];
    const when = start + index * (NOTE_SECONDS * 0.55 + NOTE_GAP_SECONDS);
    playTone(ctx, frequency, when);
  }
}

function chimeDurationMs() {
  return (
    NOTIFICATION_ARRIVAL_BEEP_COUNT * (NOTE_SECONDS * 0.55 + NOTE_GAP_SECONDS) * 1000 +
    NOTE_SECONDS * 1000 +
    80
  );
}

/** Soft two-tone notification chime. Later arrivals wait so chimes do not overlap. */
export function playNotificationArrivalBeeps(): void {
  const ctx = audioContext();
  if (!ctx) return;
  queue = queue
    .then(async () => {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      if (ctx.state !== "running") return;
      scheduleChime(ctx);
      await new Promise((resolve) => {
        window.setTimeout(resolve, chimeDurationMs());
      });
    })
    .catch(() => undefined);
}
