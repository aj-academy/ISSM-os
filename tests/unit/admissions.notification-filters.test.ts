import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_DATE_PRESETS,
  NOTIFICATION_DATE_PRESET_LABELS,
  parseNotificationDateOnly,
  parseNotificationDatePreset,
  parseNotificationSourceCode,
  resolveNotificationDateRange,
} from "@/lib/notifications/notification-filters";

describe("notification filters", () => {
  it("supports all required date presets", () => {
    expect(NOTIFICATION_DATE_PRESETS).toEqual([
      "ALL",
      "TODAY",
      "YESTERDAY",
      "LAST_7_DAYS",
      "LAST_30_DAYS",
      "CUSTOM",
    ]);
    for (const preset of NOTIFICATION_DATE_PRESETS) {
      expect(NOTIFICATION_DATE_PRESET_LABELS[preset]).toBeTruthy();
      expect(parseNotificationDatePreset(preset)).toBe(preset);
      expect(parseNotificationDatePreset(preset.toLowerCase())).toBe(preset);
    }
    expect(parseNotificationDatePreset("INVALID")).toBe("ALL");
    expect(parseNotificationDatePreset(null)).toBe("ALL");
  });

  it("parses date-only strings strictly", () => {
    expect(parseNotificationDateOnly("2026-12-19")).toBe("2026-12-19");
    expect(parseNotificationDateOnly(" 2026-11-20 ")).toBe("2026-11-20");
    expect(parseNotificationDateOnly("19-12-2026")).toBeNull();
    expect(parseNotificationDateOnly("")).toBeNull();
    expect(parseNotificationDateOnly(undefined)).toBeNull();
  });

  it("parses and normalizes lead source codes", () => {
    expect(parseNotificationSourceCode("ALL")).toBeNull();
    expect(parseNotificationSourceCode("all")).toBeNull();
    expect(parseNotificationSourceCode("")).toBeNull();
    expect(parseNotificationSourceCode("shiksha")).toBe("SHIKSHA");
    expect(parseNotificationSourceCode("manual_import")).toBe("MANUAL_IMPORT");
    expect(parseNotificationSourceCode("custom-partner_2026")).toBe("CUSTOM-PARTNER_2026");
    expect(parseNotificationSourceCode("drop;table")).toBeNull();
  });

  it("resolves ALL to open bounds and IST day boundaries for presets", () => {
    const now = new Date("2026-12-19T12:00:00.000Z"); // 17:30 IST on 19 Dec 2026

    const all = resolveNotificationDateRange({
      datePreset: "ALL",
      timeZone: "Asia/Kolkata",
      now,
    });
    expect(all.fromIso).toBeNull();
    expect(all.toIso).toBeNull();

    const today = resolveNotificationDateRange({
      datePreset: "TODAY",
      timeZone: "Asia/Kolkata",
      now,
    });
    expect(today.fromIso).toBe("2026-12-18T18:30:00.000Z");
    expect(today.toIso).toBe("2026-12-19T18:29:59.999Z");

    const yesterday = resolveNotificationDateRange({
      datePreset: "YESTERDAY",
      timeZone: "Asia/Kolkata",
      now,
    });
    expect(yesterday.fromIso).toBe("2026-12-17T18:30:00.000Z");
    expect(yesterday.toIso).toBe("2026-12-18T18:29:59.999Z");

    const custom = resolveNotificationDateRange({
      datePreset: "CUSTOM",
      from: "2026-11-20",
      to: "2026-12-19",
      timeZone: "Asia/Kolkata",
      now,
    });
    expect(custom.fromIso).toBe("2026-11-19T18:30:00.000Z");
    expect(custom.toIso).toBe("2026-12-19T18:29:59.999Z");
  });
});
