import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  IDLE_GUARD_ENV_KEY,
  INACTIVITY_LIMIT_MS,
  INACTIVITY_WARNING_MS,
  idlePhase,
  isIdleGuardEnabled,
  isUserActivityEvent,
  remainingIdleMs,
} from "@/lib/auth/inactivity-policy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("local inactivity policy", () => {
  const start = Date.parse("2026-11-14T09:00:00.000Z");

  it("stays off unless NEXT_PUBLIC_ISSM_IDLE_GUARD=1", () => {
    expect(isIdleGuardEnabled({})).toBe(false);
    expect(isIdleGuardEnabled({ [IDLE_GUARD_ENV_KEY]: "" })).toBe(false);
    expect(isIdleGuardEnabled({ [IDLE_GUARD_ENV_KEY]: "true" })).toBe(false);
    expect(isIdleGuardEnabled({ [IDLE_GUARD_ENV_KEY]: "1" })).toBe(true);
    expect(read("src/components/auth/session-inactivity-guard.tsx")).toContain("isIdleGuardEnabled");
    expect(read("src/components/auth/session-inactivity-guard.tsx")).toContain("continueSessionAction");
    expect(read("src/components/auth/session-inactivity-guard.tsx")).not.toContain(
      "createBrowserSupabaseClient",
    );
    expect(read("src/server/auth/actions.ts")).toContain("export async function continueSessionAction");
  });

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
    expect(isUserActivityEvent("scroll")).toBe(false);
  });
});
