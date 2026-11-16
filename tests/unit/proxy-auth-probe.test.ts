/**
 * MOCKED regression: edge auth probe must not treat Auth outages as logout.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  requestHasSupabaseAuthCookie,
  resolveAuthProbe,
} from "@/lib/auth/proxy-auth-probe";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("resolveAuthProbe", () => {
  it("returns ok for a verified user", () => {
    expect(
      resolveAuthProbe({ userId: "u1", error: null, hasAuthCookie: true }),
    ).toBe("ok");
  });

  it("returns missing when there is no user and no auth cookie", () => {
    expect(
      resolveAuthProbe({ userId: null, error: null, hasAuthCookie: false }),
    ).toBe("missing");
  });

  it("returns missing on verified revoked credentials even with cookies", () => {
    expect(
      resolveAuthProbe({
        userId: null,
        error: {
          code: "refresh_token_not_found",
          message: "Invalid Refresh Token: Refresh Token Not Found",
        },
        hasAuthCookie: true,
      }),
    ).toBe("missing");
  });

  it("returns unreachable on Auth network timeout when cookies remain", () => {
    expect(
      resolveAuthProbe({
        userId: null,
        error: new Error("upstream timeout while contacting Auth"),
        hasAuthCookie: true,
      }),
    ).toBe("unreachable");
  });

  it("returns unreachable on Failed to fetch when cookies remain", () => {
    expect(
      resolveAuthProbe({
        userId: null,
        error: new Error("Failed to fetch"),
        hasAuthCookie: true,
      }),
    ).toBe("unreachable");
  });

  it("returns unreachable on null-user null-error refresh race when cookies remain", () => {
    expect(
      resolveAuthProbe({
        userId: null,
        error: null,
        hasAuthCookie: true,
      }),
    ).toBe("unreachable");
  });

  it("recovers to ok after temporary failure", () => {
    expect(
      resolveAuthProbe({
        userId: null,
        error: new Error("network socket hang up"),
        hasAuthCookie: true,
      }),
    ).toBe("unreachable");
    expect(
      resolveAuthProbe({
        userId: "u1",
        error: null,
        hasAuthCookie: true,
      }),
    ).toBe("ok");
  });

  it("returns missing on transient failure without auth cookies", () => {
    expect(
      resolveAuthProbe({
        userId: null,
        error: new Error("Failed to fetch"),
        hasAuthCookie: false,
      }),
    ).toBe("missing");
  });
});

describe("requestHasSupabaseAuthCookie", () => {
  it("detects auth-token cookies and ignores unrelated cookies", () => {
    expect(
      requestHasSupabaseAuthCookie([
        { name: "sb-wfjfqrhrvfxhtehipnwv-auth-token" },
        { name: "theme" },
      ]),
    ).toBe(true);
    expect(requestHasSupabaseAuthCookie([{ name: "theme" }])).toBe(false);
    // Broad sb-* alone is not enough without auth in the name.
    expect(requestHasSupabaseAuthCookie([{ name: "sb-something-else" }])).toBe(
      false,
    );
  });
});

describe("middleware/proxy source contracts", () => {
  it("uses getUser (not getSession) and try/catch for transport failures", () => {
    const middleware = read("src/server/db/middleware-client.ts");
    expect(middleware).toContain("auth.getUser()");
    expect(middleware).not.toMatch(/auth\.getSession\(/);
    expect(middleware).toContain("resolveAuthProbe");
    expect(middleware).toContain("try {");
    expect(middleware).toContain("catch (thrown)");
    expect(middleware).toContain('authProbe === "unreachable"');
    expect(middleware).toContain("cookiesToSet: []");
  });

  it("skips login redirect on unreachable probe and preserves redirect cookies otherwise", () => {
    const proxy = read("src/proxy.ts");
    expect(proxy).toContain('authProbe !== "unreachable"');
    expect(proxy).toContain("redirectWithSessionCookies");
    expect(proxy).not.toMatch(/return NextResponse\.redirect\(/);
  });
});
