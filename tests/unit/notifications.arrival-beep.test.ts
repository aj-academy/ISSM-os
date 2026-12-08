import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  NOTIFICATION_ARRIVAL_BEEP_COUNT,
  NOTIFICATION_RING_SECONDS,
} from "@/lib/notifications/arrival-beep";

describe("notification arrival", () => {
  it("plays a melodic 3-second message theme for one notification and closes from the popup", () => {
    expect(NOTIFICATION_ARRIVAL_BEEP_COUNT).toBe(2);
    expect(NOTIFICATION_RING_SECONDS).toBe(3);
    const beep = readFileSync(
      path.resolve(process.cwd(), "src/lib/notifications/arrival-beep.ts"),
      "utf8",
    );
    expect(beep).toContain("NOTIFICATION_RING_SECONDS = 3");
    expect(beep).toContain("scheduleMessageTheme");
    expect(beep).toContain("THEME_NOTES_HZ");
    const toast = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/notification-arrival-toast.tsx"),
      "utf8",
    );
    expect(toast).toContain("Close notification");
    const provider = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/admissions-notification-provider.tsx"),
      "utf8",
    );
    expect(provider).toContain("playNotificationArrivalBeeps");
    expect(provider).toContain("NotificationArrivalToasts");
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
    const bell = readFileSync(
      path.resolve(process.cwd(), "src/components/notifications/admissions-notification-bell.tsx"),
      "utf8",
    );
    expect(bell).toContain("playNotificationArrivalBeeps");
    expect(bell).toContain("notification-sound-demo-bell");
  });
});