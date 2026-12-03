import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { refreshSession } from "@/server/db/middleware-client";

const { createServerClient } = vi.hoisted(() => ({ createServerClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient }));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://test.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-key",
  }),
}));
vi.mock("@/lib/env/supabase-deployment-isolation", () => ({
  assertPublicSupabaseDeploymentIsolationFromEnv: vi.fn(),
}));

const cookie = "sb-test-auth-token";
const request = () => new NextRequest("https://example.test/admissions/dashboard?view=mine", {
  headers: { cookie: `${cookie}.0=old; ${cookie}.1=old-tail; app=keep` },
});

type CookieWrite = { name: string; value: string; options?: { path?: string; maxAge?: number } };
type CookieWriter = { cookies: { setAll: (cookies: CookieWrite[]) => void } };

beforeEach(() => { createServerClient.mockReset(); });

describe("proxy auth refresh", () => {
  it("forwards rotated chunks and writes the same rotation to the browser", async () => {
    createServerClient.mockImplementation((_url, _key, { cookies }: CookieWriter) => ({
      auth: { getUser: async () => {
        cookies.setAll([{ name: `${cookie}.1`, value: "", options: { path: "/", maxAge: 0 } }]);
        cookies.setAll([{ name: `${cookie}.0`, value: "new", options: { path: "/" } }]);
        return { data: { user: { id: "first-user" } }, error: null };
      } },
    }));

    const result = await refreshSession(request());
    expect(result.authProbe).toBe("ok");
    expect(result.response.headers.get("x-middleware-request-cookie")).toBe(`${cookie}.0=new; app=keep`);
    expect(result.response.headers.get("x-middleware-request-x-issm-pathname")).toBe("/admissions/dashboard");
    expect(result.response.cookies.get(`${cookie}.1`)?.maxAge).toBe(0);
    expect(result.response.cookies.get(`${cookie}.0`)?.value).toBe("new");
    expect(result.cookiesToSet).toHaveLength(2);
  });

  it("preserves a successful rotation when the subsequent user probe returns a 504", async () => {
    createServerClient.mockImplementation((_url, _key, { cookies }: CookieWriter) => ({
      auth: { getUser: async () => {
        cookies.setAll([{ name: `${cookie}.0`, value: "rotated", options: { path: "/" } }]);
        return { data: { user: null }, error: { status: 504, message: "unknown error" } };
      } },
    }));
    const result = await refreshSession(request());
    expect(result.authProbe).toBe("unreachable");
    expect(result.response.headers.get("x-middleware-request-cookie")).toContain(`${cookie}.0=rotated`);
    expect(result.response.cookies.get(`${cookie}.0`)?.value).toBe("rotated");
  });

  it("discards a cookie-clear-only write during a transient failure", async () => {
    createServerClient.mockImplementation((_url, _key, { cookies }: CookieWriter) => ({
      auth: { getUser: async () => {
        cookies.setAll([{ name: `${cookie}.0`, value: "", options: { path: "/", maxAge: 0 } }]);
        throw new Error("upstream timeout");
      } },
    }));
    const incoming = request();
    const originalCookieHeader = incoming.headers.get("cookie");
    const result = await refreshSession(incoming);
    expect(result.authProbe).toBe("unreachable");
    expect(result.response.headers.get("x-middleware-request-cookie")).toBe(originalCookieHeader);
    expect(incoming.headers.get("cookie")).toBe(originalCookieHeader);
    expect(result.response.cookies.getAll()).toEqual([]);
  });

  it("does not construct an Auth client for an anonymous request", async () => {
    const result = await refreshSession(new NextRequest("https://example.test/admissions/dashboard"));
    expect(result.authProbe).toBe("missing");
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("skips Auth probe on GET requests to public login routes even if stale cookies exist", async () => {
    const result = await refreshSession(
      new NextRequest("https://example.test/admissions/login", {
        headers: { cookie: `${cookie}.0=stale` },
      }),
    );
    expect(result.authProbe).toBe("missing");
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("propagates a definitive revocation and clears stale cookie chunks", async () => {
    createServerClient.mockImplementation((_url, _key, { cookies }: CookieWriter) => ({
      auth: { getUser: async () => {
        cookies.setAll([0, 1].map((index) => ({ name: `${cookie}.${index}`, value: "", options: { maxAge: 0 } })));
        return { data: { user: null }, error: { status: 401, code: "session_not_found" } };
      } },
    }));
    const result = await refreshSession(request());
    expect(result.authProbe).toBe("missing");
    expect(result.response.headers.get("x-middleware-request-cookie")).toBe("app=keep");
    expect(result.response.cookies.getAll().map(({ maxAge }) => maxAge)).toEqual([0, 0]);
  });
});
