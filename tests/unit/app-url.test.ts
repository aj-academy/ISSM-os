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

  it("does not keep localhost when running on Vercel Production", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://issm-os.vercel.app");
  });

  it("preserves Production host when VERCEL_ENV is production", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://issm-os.vercel.app");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "issm-os-git-main-ajacademys-projects.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://issm-os.vercel.app");
  });

  it("uses VERCEL_URL on Preview when APP_URL is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "issm-os-git-fix-nextjs-security-oct2026.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe(
      "https://issm-os-git-fix-nextjs-security-oct2026.vercel.app",
    );
  });

  it("does not fall back to Production host on Preview", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "preview-deploy.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://preview-deploy.vercel.app");
    expect(resolveAppUrl()).not.toContain("issm-os.vercel.app");
  });

  it("ignores a Preview APP_URL that matches the Production host", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://issm-os.vercel.app");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "preview-only.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://preview-only.vercel.app");
  });

  it("allows an explicit Preview APP_URL that is not Production", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://qa-preview.example.edu");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "ignored-when-configured.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("https://qa-preview.example.edu");
  });

  it("fails closed on Preview when no safe deployment origin exists", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(() => resolveAppUrl()).toThrow(/PREVIEW_APP_URL_UNAVAILABLE/);
  });

  it("rejects malformed VERCEL_URL values on Preview", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "https://evil.example/path?next=https://issm-os.vercel.app");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(() => resolveAppUrl()).toThrow(/PREVIEW_APP_URL_UNAVAILABLE/);
  });

  it("keeps localhost for local development", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    const { resolveAppUrl } = await import("@/lib/env/app-url");
    expect(resolveAppUrl()).toBe("http://localhost:3000");
  });

  it("authInviteRedirectTo uses configured app origin and encoded reset path", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://issm-os.vercel.app");
    const { authInviteRedirectTo } = await import("@/lib/env/app-url");
    expect(authInviteRedirectTo("ADMISSIONS")).toBe(
      "https://issm-os.vercel.app/auth/callback?next=%2Freset-password%3Fmodule%3DADMISSIONS",
    );
  });

  it("auth invite and vendor reset links stay on the Preview host", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "issm-os.vercel.app");
    vi.stubEnv("VERCEL_URL", "security-preview.vercel.app");
    const { authInviteRedirectTo, authVendorInviteRedirectTo } = await import(
      "@/lib/env/app-url"
    );
    expect(authInviteRedirectTo("ACADEMICS")).toBe(
      "https://security-preview.vercel.app/auth/callback?next=%2Freset-password%3Fmodule%3DACADEMICS",
    );
    expect(authVendorInviteRedirectTo()).toBe(
      "https://security-preview.vercel.app/auth/callback?next=%2Freset-password%3Fmodule%3DVENDOR",
    );
    expect(authInviteRedirectTo("ADMISSIONS")).not.toContain("issm-os.vercel.app");
  });
});

describe("normalizeDeployedOrigin", () => {
  afterEach(() => {
    vi.resetModules();
  });

  it("accepts bare hosts and absolute https origins", async () => {
    const { normalizeDeployedOrigin } = await import("@/lib/env/app-url");
    expect(normalizeDeployedOrigin("issm-os.vercel.app")).toBe("https://issm-os.vercel.app");
    expect(normalizeDeployedOrigin("https://issm-os.vercel.app/")).toBe(
      "https://issm-os.vercel.app",
    );
  });

  it("rejects credentials, paths, and query strings", async () => {
    const { normalizeDeployedOrigin } = await import("@/lib/env/app-url");
    expect(normalizeDeployedOrigin("https://user:pass@evil.example")).toBeNull();
    expect(normalizeDeployedOrigin("https://evil.example/callback")).toBeNull();
    expect(normalizeDeployedOrigin("javascript:alert(1)")).toBeNull();
    expect(normalizeDeployedOrigin("")).toBeNull();
  });
});
