import { afterEach, describe, expect, it } from "vitest";
import {
  QA_SUPABASE_HOST,
  getPublicSupabaseConfigDiagnostics,
  isPublicSupabaseConfigured,
  normalizePublicEnvValue,
  readPublicEnvValue,
} from "@/lib/env/public";

const KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_APP_URL",
  "VERCEL_ENV",
] as const;

const snapshot: Record<string, string | undefined> = {};

function stashEnv() {
  for (const key of KEYS) {
    snapshot[key] = process.env[key];
  }
}

function restoreEnv() {
  for (const key of KEYS) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  restoreEnv();
});

describe("public Supabase env normalization", () => {
  it("trims whitespace and strips a single wrapping quote pair", () => {
    expect(normalizePublicEnvValue('  "https://example.supabase.co"  ')).toBe(
      "https://example.supabase.co",
    );
    expect(normalizePublicEnvValue("  'abc'  ")).toBe("abc");
    expect(normalizePublicEnvValue(undefined)).toBe("");
  });

  it("treats trimmed QA URL + non-empty publishable key as configured", () => {
    stashEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = `  https://${QA_SUPABASE_HOST}  `;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "  qa-publishable-test  ";
    expect(isPublicSupabaseConfigured()).toBe(true);
    expect(readPublicEnvValue("NEXT_PUBLIC_SUPABASE_URL")).toBe(
      `https://${QA_SUPABASE_HOST}`,
    );
  });

  it("fails closed when URL lacks https or key is empty", () => {
    stashEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = `http://${QA_SUPABASE_HOST}`;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "qa-publishable-test";
    expect(isPublicSupabaseConfigured()).toBe(false);

    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${QA_SUPABASE_HOST}`;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "   ";
    expect(isPublicSupabaseConfigured()).toBe(false);
  });

  it("emits boolean-only diagnostics without raw secrets", () => {
    stashEnv();
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${QA_SUPABASE_HOST}`;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "qa-publishable-test";
    const diagnostics = getPublicSupabaseConfigDiagnostics();
    expect(diagnostics).toEqual({
      qaUrlPresent: true,
      urlHasHttps: true,
      urlMatchesQaHost: true,
      publishableKeyPresent: true,
      configurationCheckResult: true,
      vercelPreviewEnv: true,
    });
    expect(JSON.stringify(diagnostics)).not.toContain("qa-publishable-test");
    expect(JSON.stringify(diagnostics)).not.toContain(QA_SUPABASE_HOST);
  });
});
