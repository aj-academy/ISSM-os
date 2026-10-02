import { describe, expect, it, afterEach, vi } from "vitest";

describe("resolveAppUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("prefers an explicit non-localhost NEXT_PUBLIC_APP_URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://college.example.edu");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_URL", "issm-os.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://college.example.edu");
  });

  it("does not keep localhost when running on Vercel", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://issm-os.vercel.app");
  });

  it("authInviteRedirectTo uses configured app origin and encoded reset path", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://issm-os.vercel.app");
    const { authInviteRedirectTo } = await import("@/lib/env/app-url");
    expect(authInviteRedirectTo("ADMISSIONS")).toBe(
      "https://issm-os.vercel.app/auth/callback?next=%2Freset-password%3Fmodule%3DADMISSIONS",
    );
  });
});
