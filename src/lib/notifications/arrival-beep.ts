/**
 * Full in-app notification ringtone.
 * Plays a continuous dual-tone ring for about three seconds (not a short beep).
 */
export const NOTIFICATION_ARRIVAL_BEEP_COUNT = 2;

/** Total ring length for one arriving notification. */
export const NOTIFICATION_RING_SECONDS = 3;

const RING_A_HZ = 440;
const RING_B_HZ = 480;
const BURST_ON_SECONDS = 0.4;
const BURST_OFF_SECONDS = 0.2;
const PEAK_GAIN = 0.14;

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

function scheduleRingBurst(ctx: AudioContext, when: number, duration: number) {
  const oscA = ctx.createOscillator();
  const oscB = ctx.createOscillator();
  const gain = ctx.createGain();

  oscA.type = "sine";
  oscB.type = "sine";
  oscA.frequency.setValueAtTime(RING_A_HZ, when);
  oscB.frequency.setValueAtTime(RING_B_HZ, when);

  // Soft attack / release so the continuous ring is not a clicky beep.
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, when + 0.04);
  gain.gain.setValueAtTime(PEAK_GAIN, when + Math.max(0.05, duration - 0.08));
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  oscA.connect(gain);
  oscB.connect(gain);
  gain.connect(ctx.destination);

  oscA.start(when);
  oscB.start(when);
  oscA.stop(when + duration + 0.02);
  oscB.stop(when + duration + 0.02);
}

/** Classic ring cadence: on / off bursts across the full ringtone window. */
function scheduleFullRingtone(ctx: AudioContext) {
  const start = ctx.currentTime + 0.02;
  const cycle = BURST_ON_SECONDS + BURST_OFF_SECONDS;
  let elapsed = 0;
  while (elapsed < NOTIFICATION_RING_SECONDS) {
    const remaining = NOTIFICATION_RING_SECONDS - elapsed;
    const on = Math.min(BURST_ON_SECONDS, remaining);
    if (on > 0.05) {
      scheduleRingBurst(ctx, start + elapsed, on);
    }
    elapsed += cycle;
  }
}

/** Continuous full notification ring (~3s). Later arrivals wait so rings do not overlap. */
export function playNotificationArrivalBeeps(): void {
  const ctx = audioContext();
  if (!ctx) return;
  queue = queue
    .then(async () => {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      if (ctx.state !== "running") return;
      scheduleFullRingtone(ctx);
      await new Promise((resolve) => {
        window.setTimeout(resolve, NOTIFICATION_RING_SECONDS * 1000 + 120);
      });
    })
    .catch(() => undefined);
}
