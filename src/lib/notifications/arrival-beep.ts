/**
 * Full in-app message notification ringtone.
 * Dual-tone phone ring (440 Hz + 480 Hz) with a classic ring-ring cadence
 * for about three seconds — not a short beep.
 */
export const NOTIFICATION_ARRIVAL_BEEP_COUNT = 2;

/** Total ringtone length for one arriving notification. */
export const NOTIFICATION_RING_SECONDS = 3;

/** North-American telephone ring pair. */
const RING_A_HZ = 440;
const RING_B_HZ = 480;

/** Classic double-ring: on, short gap, on, longer pause, then repeat. */
const BURST_ON_SECONDS = 0.4;
const BURST_INNER_GAP_SECONDS = 0.2;
const BURST_OUTER_GAP_SECONDS = 0.55;
const PEAK_GAIN = 0.18;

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

  // Fast edge so it reads as a phone ring, not a soft chime.
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, when + 0.015);
  gain.gain.setValueAtTime(PEAK_GAIN, when + Math.max(0.04, duration - 0.05));
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

  oscA.connect(gain);
  oscB.connect(gain);
  gain.connect(ctx.destination);

  oscA.start(when);
  oscB.start(when);
  oscA.stop(when + duration + 0.02);
  oscB.stop(when + duration + 0.02);
}

/**
 * Phone-style cadence: ring-ring … ring-ring across the ringtone window.
 * Pattern per cycle: ON · short gap · ON · longer gap.
 */
function scheduleFullRingtone(ctx: AudioContext) {
  const start = ctx.currentTime + 0.02;
  const pairSpan =
    BURST_ON_SECONDS +
    BURST_INNER_GAP_SECONDS +
    BURST_ON_SECONDS +
    BURST_OUTER_GAP_SECONDS;
  let elapsed = 0;

  while (elapsed < NOTIFICATION_RING_SECONDS) {
    const firstOn = Math.min(BURST_ON_SECONDS, NOTIFICATION_RING_SECONDS - elapsed);
    if (firstOn > 0.05) {
      scheduleRingBurst(ctx, start + elapsed, firstOn);
    }
    elapsed += BURST_ON_SECONDS + BURST_INNER_GAP_SECONDS;

    if (elapsed >= NOTIFICATION_RING_SECONDS) break;

    const secondOn = Math.min(BURST_ON_SECONDS, NOTIFICATION_RING_SECONDS - elapsed);
    if (secondOn > 0.05) {
      scheduleRingBurst(ctx, start + elapsed, secondOn);
    }
    elapsed += BURST_ON_SECONDS + BURST_OUTER_GAP_SECONDS;

    // Safety: avoid a tight spin if constants are ever mis-set.
    if (pairSpan <= 0) break;
  }
}

/** Continuous phone-like message ring (~3s). Later arrivals wait so rings do not overlap. */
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
        window.setTimeout(resolve, NOTIFICATION_RING_SECONDS * 1000 + 150);
      });
    })
    .catch(() => undefined);
}
