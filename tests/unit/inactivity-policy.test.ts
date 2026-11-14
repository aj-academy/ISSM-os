import { describe, expect, it } from "vitest";
import {
  INACTIVITY_LIMIT_MS,
  INACTIVITY_WARNING_MS,
  idlePhase,
  isUserActivityEvent,
  remainingIdleMs,
} from "@/lib/auth/inactivity-policy";

describe("local inactivity policy", () => {
  const start = Date.parse("2026-11-14T09:00:00.000Z");

  it("keeps an active session until the warning window", () => {
    expect(idlePhase(start, start + INACTIVITY_LIMIT_MS - INACTIVITY_WARNING_MS - 1)).toBe("active");
  });

  it("warns five minutes before the limit", () => {
    expect(idlePhase(start, start + INACTIVITY_LIMIT_MS - INACTIVITY_WARNING_MS)).toBe("warning");
    expect(remainingIdleMs(start, start + INACTIVITY_LIMIT_MS - INACTIVITY_WARNING_MS)).toBe(
      INACTIVITY_WARNING_MS,
    );
  });

  it("expires at 30 minutes and ignores clock skew into the future", () => {
    expect(idlePhase(start, start + INACTIVITY_LIMIT_MS)).toBe("expired");
    expect(idlePhase(start, start - 1_000)).toBe("active");
    expect(remainingIdleMs(start, start + INACTIVITY_LIMIT_MS + 5_000)).toBe(0);
  });

  it("counts keyboard, pointer, and touch as activity, not token refresh", () => {
    expect(isUserActivityEvent("keydown")).toBe(true);
    expect(isUserActivityEvent("pointerdown")).toBe(true);
    expect(isUserActivityEvent("touchstart")).toBe(true);
    expect(isUserActivityEvent("visibilitychange")).toBe(false);
    expect(isUserActivityEvent("focus")).toBe(false);
  });
});
