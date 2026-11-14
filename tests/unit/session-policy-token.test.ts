import { describe, expect, it } from "vitest";
import {
  readAccessTokenClaims,
  signSessionPolicyToken,
  verifySessionPolicyToken,
} from "@/lib/auth/session-policy-token";
import {
  GSA_MAX_LIFETIME_MS,
  REGULAR_MAX_LIFETIME_MS,
  evaluateSessionPolicy,
} from "@/lib/auth/session-policy";

const SECRET = "unit-test-session-policy-secret";

function fakeAccessToken(claims: Record<string, unknown>) {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("signed session-policy tokens", () => {
  const startedAt = Date.parse("2026-11-14T08:00:00.000Z");

  it("round-trips a valid start stamp", () => {
    const token = signSessionPolicyToken(
      { sessionId: "sess-a", userId: "user-1", at: startedAt },
      SECRET,
    );
    expect(verifySessionPolicyToken(token, SECRET)).toEqual({
      sessionId: "sess-a",
      userId: "user-1",
      at: startedAt,
    });
  });

  it("rejects tampered start stamps and wrong secrets", () => {
    const token = signSessionPolicyToken(
      { sessionId: "sess-a", userId: "user-1", at: startedAt },
      SECRET,
    );
    const parts = token.split(".");
    parts[3] = String(startedAt + 60_000);
    expect(verifySessionPolicyToken(parts.join("."), SECRET)).toBeNull();
    expect(verifySessionPolicyToken(`${token}x`, SECRET)).toBeNull();
    expect(verifySessionPolicyToken(token, "other-secret")).toBeNull();
    expect(verifySessionPolicyToken(String(startedAt), SECRET)).toBeNull();
    expect(
      verifySessionPolicyToken(
        signSessionPolicyToken(
          { sessionId: "sess-b", userId: "user-1", at: startedAt },
          SECRET,
        ),
        SECRET,
      )?.sessionId,
    ).toBe("sess-b");
  });

  it("reads session_id from access tokens without using refreshed iat as authority", () => {
    const token = fakeAccessToken({
      sub: "user-1",
      session_id: "sess-a",
      iat: Math.floor(startedAt / 1000) + 3_600,
    });
    expect(readAccessTokenClaims(token)).toEqual({
      sessionId: "sess-a",
      userId: "user-1",
      iat: Math.floor(startedAt / 1000) + 3_600,
    });
  });

  it("does not extend absolute lifetime when a start stamp is missing", () => {
    // Application path: missing/invalid stamp => reauth. Evaluation itself never
    // invents a later start from "now".
    const decision = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt + REGULAR_MAX_LIFETIME_MS,
      isGlobalSuperAdmin: false,
      now: startedAt + REGULAR_MAX_LIFETIME_MS,
    });
    expect(decision.kind).toBe("expired");
    if (decision.kind === "expired") {
      expect(decision.reason).toBe("absolute");
      expect(decision.absoluteExpiresAt).toBe(startedAt + REGULAR_MAX_LIFETIME_MS);
    }
  });

  it("keeps GSA absolute expiry fixed when activity continues", () => {
    const now = startedAt + GSA_MAX_LIFETIME_MS - 60_000;
    const decision = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: now,
      isGlobalSuperAdmin: true,
      now,
    });
    expect(decision.absoluteExpiresAt).toBe(startedAt + GSA_MAX_LIFETIME_MS);
    expect(decision.kind).not.toBe("expired");
  });

  it("treats deleted activity as startedAt rather than a fresh idle clock", () => {
    const now = startedAt + 20 * 60 * 1000;
    const withMissingActivity = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt,
      isGlobalSuperAdmin: false,
      now,
    });
    expect(withMissingActivity.kind).toBe("active");

    const afterIdle = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt,
      isGlobalSuperAdmin: false,
      now: startedAt + 30 * 60 * 1000,
    });
    expect(afterIdle.kind).toBe("expired");
    if (afterIdle.kind === "expired") {
      expect(afterIdle.reason).toBe("idle");
    }
  });
});
