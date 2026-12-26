import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  NOTIFICATION_ARRIVAL_BEEP_COUNT,
  NOTIFICATION_RING_SECONDS,
  NOTIFICATION_SPACELINE_MOTIF_SECONDS,
  NOTIFICATION_SPACELINE_REPEAT_GAP_SECONDS,
} from "@/lib/notifications/arrival-beep";

describe("notification arrival", () => {
  it("plays Spaceline twice for one notification and closes from the popup", () => {
    expect(NOTIFICATION_ARRIVAL_BEEP_COUNT).toBe(2);
    expect(NOTIFICATION_SPACELINE_MOTIF_SECONDS).toBe(0.95);
    expect(NOTIFICATION_SPACELINE_REPEAT_GAP_SECONDS).toBe(0.22);
    expect(NOTIFICATION_RING_SECONDS).toBeCloseTo(
      NOTIFICATION_ARRIVAL_BEEP_COUNT * NOTIFICATION_SPACELINE_MOTIF_SECONDS +
        (NOTIFICATION_ARRIVAL_BEEP_COUNT - 1) * NOTIFICATION_SPACELINE_REPEAT_GAP_SECONDS,
      5,
    );
    const beep = readFileSync(
      path.resolve(process.cwd(), "src/lib/notifications/arrival-beep.ts"),
      "utf8",
    );
    expect(beep).toContain("SPACELINE_NOTES_HZ");
    expect(beep).toContain("scheduleSpacelineMotif");
    expect(beep).toContain("NOTIFICATION_ARRIVAL_BEEP_COUNT");
    expect(beep).toContain("for (let play = 0; play < NOTIFICATION_ARRIVAL_BEEP_COUNT");
    const toast = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/notification-arrival-toast.tsx"),
      "utf8",
    );
    expect(toast).toContain("Close notification");
    expect(toast).toContain("ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS");
    expect(toast).toContain("syncArrivalDismissTimers");
    const provider = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/admissions-notification-provider.tsx"),
      "utf8",
    );
    expect(provider).toContain("playNotificationArrivalBeeps");
    expect(provider).toContain("NotificationArrivalToasts");
    expect(provider).toContain("ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS");
    const admissionsLayout = readFileSync(
      path.resolve(process.cwd(), "src/app/(protected)/admissions/layout.tsx"),
      "utf8",
    );
    expect(admissionsLayout).toContain("ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS");
    expect(admissionsLayout).toContain("defaultDurationMs={ADMISSIONS_TOAST_DURATION_MS}");
    const layout = readFileSync(
      path.resolve(process.cwd(), "src/app/(protected)/layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("AdmissionsNotificationProvider");
  });

  it("offers a click demo for the notification sound", () => {
    const settings = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/admissions-notification-settings.tsx"),
      "utf8",
    );
    expect(settings).toContain("playNotificationArrivalBeeps");
    expect(settings).toContain("notification-sound-demo");
    expect(settings).toContain("Play notification sound");
    expect(settings).toContain("notification-sound-mute");
    expect(settings).toContain("setNotificationSoundMuted");
    expect(settings).toContain("Play the alert sound");
    const bell = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/admissions-notification-bell.tsx"),
      "utf8",
    );
    expect(bell).toContain("toggleNotificationSoundMuted");
    expect(bell).toContain("notification-sound-mute-nav");
    expect(bell).toContain("Mute notification sound");
    const beep = readFileSync(
      path.resolve(process.cwd(), "src/lib/notifications/arrival-beep.ts"),
      "utf8",
    );
    expect(beep).toContain("isNotificationSoundMuted");
    expect(beep).toContain("stopNotificationArrivalBeeps");
    expect(beep).toContain("NOTIFICATION_SOUND_MUTE_STORAGE_KEY");
  });
});
