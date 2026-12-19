import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  exchangeCodeForSession,
  verifyOtp,
  assertIsolation,
  cookiesWrittenOnSuccess,
} = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
  assertIsolation: vi.fn(),
  cookiesWrittenOnSuccess: [
    {
      name: "sb-wfjfqrhrvfxhtehipnwv-auth-token",
      value: "session-cookie-value",
      options: { path: "/", httpOnly: true, sameSite: "lax" as const },
    },
  ],
}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://wfjfqrhrvfxhtehipnwv.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  }),
}));

vi.mock("@/lib/env/supabase-deployment-isolation", () => ({
  assertPublicSupabaseDeploymentIsolationFromEnv: assertIsolation,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    config: {
      cookies: {
        getAll: () => Array<{ name: string; value: string }>;
        setAll: (
          cookies: Array<{ name: string; value: string; options?: Record<string, unknown> }>,
        ) => void;
      };
    },
  ) => ({
    auth: {
      exchangeCodeForSession: async (code: string) => {
        const result = await exchangeCodeForSession(code);
        // Simulate partial or full cookie writes to ensure failed calls clear cookiesToSet.
        if (result?.writeCookies !== false) {
          config.cookies.setAll(cookiesWrittenOnSuccess);
        }
        return { error: result?.error ?? null };
      },
      verifyOtp: async (params: { token_hash: string; type: string }) => {
        const result = await verifyOtp(params);
        if (result?.writeCookies !== false) {
          config.cookies.setAll(cookiesWrittenOnSuccess);
        }
        return { error: result?.error ?? null };
      },
    },
  }),
}));

import { GET } from "@/app/auth/callback/route";

function makeRequest(pathWithQuery: string) {
  return new NextRequest(`https://issm.test${pathWithQuery}`);
}

describe("GET /auth/callback (P0-A invitation, recovery & PKCE compatibility)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("preserves existing PKCE code exchange flow and SSR cookie persistence", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: null });

    const response = await GET(
      makeRequest("/auth/callback?code=pkce-code-123&next=%2Freset-password%3Fmodule%3DACADEMICS"),
    );

    expect(exchangeCodeForSession).toHaveBeenCalledWith("pkce-code-123");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://issm.test/reset-password?module=ACADEMICS",
    );
    expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")?.value).toBe(
      "session-cookie-value",
    );
  });

  it("verifies student invitation token_hash via verifyOtp and sets SSR session cookies", async () => {
    verifyOtp.mockResolvedValue({ error: null });

    const response = await GET(
      makeRequest(
        "/auth/callback?token_hash=invite-hash-abc&type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS",
      ),
    );

    expect(verifyOtp).toHaveBeenCalledWith({
      token_hash: "invite-hash-abc",
      type: "invite",
    });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://issm.test/reset-password?module=ACADEMICS",
    );
    expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")?.value).toBe(
      "session-cookie-value",
    );
  });

  it("verifies recovery token_hash for existing confirmed students and staff modules", async () => {
    verifyOtp.mockResolvedValue({ error: null });

    const academicsRes = await GET(
      makeRequest(
        "/auth/callback?token_hash=rec-hash-1&type=recovery&next=%2Freset-password%3Fmodule%3DACADEMICS",
      ),
    );
    expect(academicsRes.headers.get("location")).toBe(
      "https://issm.test/reset-password?module=ACADEMICS",
    );

    const admissionsRes = await GET(
      makeRequest(
        "/auth/callback?token_hash=rec-hash-2&type=recovery&next=%2Freset-password%3Fmodule%3DADMISSIONS",
      ),
    );
    expect(admissionsRes.headers.get("location")).toBe(
      "https://issm.test/reset-password?module=ADMISSIONS",
    );

    const placementsRes = await GET(
      makeRequest(
        "/auth/callback?token_hash=rec-hash-3&type=recovery&next=%2Freset-password%3Fmodule%3DPLACEMENTS",
      ),
    );
    expect(placementsRes.headers.get("location")).toBe(
      "https://issm.test/reset-password?module=PLACEMENTS",
    );

    const vendorRes = await GET(
      makeRequest(
        "/auth/callback?token_hash=rec-hash-4&type=recovery&next=%2Freset-password%3Fmodule%3DVENDOR",
      ),
    );
    expect(vendorRes.headers.get("location")).toBe(
      "https://issm.test/reset-password?module=VENDOR",
    );
    expect(verifyOtp).toHaveBeenCalledTimes(4);
  });

  it("clears partial cookies and routes expired/invalid token_hash links to recovery failure", async () => {
    verifyOtp.mockResolvedValue({
      error: { message: "Token has expired or is invalid", status: 403 },
      writeCookies: true,
    });

    const response = await GET(
      makeRequest(
        "/auth/callback?token_hash=expired-hash&type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS",
      ),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://issm.test/forgot-password?error=recovery_link_invalid&module=ACADEMICS",
    );
    expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")).toBeUndefined();

    const vendorFail = await GET(
      makeRequest(
        "/auth/callback?token_hash=bad-vendor&type=recovery&next=%2Freset-password%3Fmodule%3DVENDOR",
      ),
    );
    expect(vendorFail.headers.get("location")).toBe(
      "https://issm.test/vendor/forgot-password?error=recovery_link_invalid",
    );
  });

  it("rejects unsupported OTP types without calling verifyOtp", async () => {
    for (const otpType of ["magiclink", "signup", "email", "email_change", "sms", ""]) {
      const response = await GET(
        makeRequest(
          `/auth/callback?token_hash=some-hash&type=${encodeURIComponent(otpType)}&next=%2Freset-password%3Fmodule%3DACADEMICS`,
        ),
      );
      expect(verifyOtp).not.toHaveBeenCalled();
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "https://issm.test/forgot-password?error=recovery_link_invalid&module=ACADEMICS",
      );
      expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")).toBeUndefined();
    }
  });

  it("rejects malformed token_hash, missing type, and mixed code+token_hash flow confusion", async () => {
    const cases = [
      "/auth/callback?token_hash=hash&next=%2Freset-password%3Fmodule%3DACADEMICS",
      "/auth/callback?type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS",
      "/auth/callback?token_hash=%20%20&type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS",
      "/auth/callback?token_hash=has%20space&type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS",
      `/auth/callback?token_hash=${"a".repeat(513)}&type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS`,
      "/auth/callback?code=pkce&token_hash=hash&type=invite&next=%2Freset-password%3Fmodule%3DACADEMICS",
    ];

    for (const url of cases) {
      const response = await GET(makeRequest(url));
      expect(verifyOtp).not.toHaveBeenCalled();
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
      expect(response.headers.get("location")).toBe(
        "https://issm.test/forgot-password?error=recovery_link_invalid&module=ACADEMICS",
      );
      expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")).toBeUndefined();
    }
  });

  it("allows safe relative staff/student destinations and collapses malicious or nested redirects", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: null });
    verifyOtp.mockResolvedValue({ error: null });

    const staffOk = await GET(
      makeRequest("/auth/callback?code=staff-pkce&next=%2Fadmissions%2Fdashboard%3Ftab%3Dleads"),
    );
    expect(staffOk.headers.get("location")).toBe(
      "https://issm.test/admissions/dashboard?tab=leads",
    );

    const maliciousNexts = [
      "https://evil.example/phish",
      "//evil.example/phish",
      "/\\evil.example/phish",
      "/auth/callback?next=/reset-password?module=ACADEMICS",
      "/auth/callback/",
      "/auth/callback/nested?next=/reset-password",
      "javascript:alert(1)",
    ];

    for (const badNext of maliciousNexts) {
      const response = await GET(
        makeRequest(`/auth/callback?token_hash=good-hash&type=invite&next=${encodeURIComponent(badNext)}`),
      );
      // Malicious next collapses; invite/recovery still land on the password form, never an open redirect.
      expect(response.headers.get("location")).toBe("https://issm.test/reset-password");
    }
  });

  it("never exposes reset-password when both code and token_hash are absent", async () => {
    const response = await GET(
      makeRequest("/auth/callback?next=%2Freset-password%3Fmodule%3DACADEMICS"),
    );
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe(
      "https://issm.test/forgot-password?error=recovery_link_invalid&module=ACADEMICS",
    );
  });
});

