/** One arriving notification plays this many short beeps. */
export const NOTIFICATION_ARRIVAL_BEEP_COUNT = 2;

const BEEP_GAP_SECONDS = 0.32;
const BEEP_LENGTH_SECONDS = 0.16;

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

function schedulePair(ctx: AudioContext) {
  const start = ctx.currentTime + 0.02;
  for (let index = 0; index < NOTIFICATION_ARRIVAL_BEEP_COUNT; index += 1) {
    const when = start + index * BEEP_GAP_SECONDS;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.07, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + BEEP_LENGTH_SECONDS);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(when);
    oscillator.stop(when + BEEP_LENGTH_SECONDS + 0.02);
  }
}

/** Two short beeps for one notification. Later arrivals wait so the pairs do not overlap. */
export function playNotificationArrivalBeeps(): void {
  const ctx = audioContext();
  if (!ctx) return;
  queue = queue
    .then(async () => {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      if (ctx.state !== "running") return;
      schedulePair(ctx);
      await new Promise((resolve) => {
        window.setTimeout(resolve, NOTIFICATION_ARRIVAL_BEEP_COUNT * BEEP_GAP_SECONDS * 1000 + 40);
      });
    })
    .catch(() => undefined);
}
