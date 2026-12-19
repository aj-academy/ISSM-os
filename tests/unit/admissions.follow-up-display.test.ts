import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  followUpDisplayLabel,
  formatFollowUpDateTime,
} from "@/lib/admissions/follow-up-display";

describe("follow-up display labels", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats absolute stamps as slash-separated dd/mm/yyyy with clock", () => {
    expect(formatFollowUpDateTime("2026-12-17T04:30:00.000Z", "Asia/Kolkata")).toBe(
      "17/12/2026, 10:00",
    );
  });

  it("labels today, tomorrow, and day after without duplicating relative words", () => {
    const zone = "Asia/Kolkata";
    expect(followUpDisplayLabel("2026-12-17T04:30:00.000Z", zone)).toEqual({
      label: "Today · 17/12/2026, 10:00",
      tone: "warning",
    });
    expect(followUpDisplayLabel("2026-12-18T04:30:00.000Z", zone)).toEqual({
      label: "Tomorrow · 18/12/2026, 10:00",
      tone: "info",
    });
    expect(followUpDisplayLabel("2026-12-19T04:30:00.000Z", zone)).toEqual({
      label: "Day after · 19/12/2026, 10:00",
      tone: "info",
    });
  });

  it("keeps later days as absolute dates only", () => {
    expect(followUpDisplayLabel("2026-12-20T04:30:00.000Z", "Asia/Kolkata")).toEqual({
      label: "20/12/2026, 10:00",
      tone: "neutral",
    });
  });
});
