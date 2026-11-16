import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  PRODUCTION_SUPABASE_PROJECT_REF,
  QA_SUPABASE_PROJECT_REF,
  assertSupabaseDeploymentIsolation,
  evaluateSupabaseDeploymentIsolation,
  extractSupabaseProjectRefFromApiKey,
  extractSupabaseProjectRefFromUrl,
  SupabaseDeploymentIsolationError,
} from "@/lib/env/supabase-deployment-isolation";

function supabaseUrl(ref: string) {
  return `https://${ref}.supabase.co`;
}

/** Unsigned JWT-shaped key with a `ref` claim (signature is fake; decode-only). */
function fakeKey(ref: string) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ ref, role: "anon" })).toString("base64url");
  return `${header}.${payload}.sig`;
}

describe("supabase deployment isolation", () => {
  it("extracts project ref from hosted Supabase URL", () => {
    expect(extractSupabaseProjectRefFromUrl(supabaseUrl(QA_SUPABASE_PROJECT_REF))).toBe(
      QA_SUPABASE_PROJECT_REF,
    );
    expect(extractSupabaseProjectRefFromUrl("not-a-url")).toBeNull();
  });

  it("best-effort extracts ref from JWT-shaped API keys; opaque keys return null", () => {
    expect(extractSupabaseProjectRefFromApiKey(fakeKey(QA_SUPABASE_PROJECT_REF))).toBe(
      QA_SUPABASE_PROJECT_REF,
    );
    expect(extractSupabaseProjectRefFromApiKey("sb_secret_opaque_not_jwt")).toBeNull();
  });

  it("rejects Preview + Production Supabase URL", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      vercelEnv: "preview",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("PREVIEW_PRODUCTION_SUPABASE_FORBIDDEN");
    }
  });

  it("accepts Preview + QA URL with expected QA ref", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(QA_SUPABASE_PROJECT_REF),
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      vercelEnv: "preview",
    });
    expect(result).toEqual({
      ok: true,
      surface: "preview",
      projectRef: QA_SUPABASE_PROJECT_REF,
    });
  });

  it("allows Preview when expected ref is missing but URL already targets QA", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(QA_SUPABASE_PROJECT_REF),
      vercelEnv: "preview",
    });
    expect(result).toEqual({
      ok: true,
      surface: "preview",
      projectRef: QA_SUPABASE_PROJECT_REF,
    });
  });

  it("rejects Preview when expected ref is Production", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      expectedProjectRef: PRODUCTION_SUPABASE_PROJECT_REF,
      vercelEnv: "preview",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PREVIEW_EXPECTED_PRODUCTION_FORBIDDEN");
  });

  it("rejects Preview secret key whose JWT ref is Production when checkSecretKey is on", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(QA_SUPABASE_PROJECT_REF),
      secretKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      vercelEnv: "preview",
      checkSecretKey: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(["SUPABASE_KEY_URL_REF_MISMATCH", "PREVIEW_PRODUCTION_KEY_FORBIDDEN"]).toContain(
        result.code,
      );
    }
  });

  it("accepts Production + Production URL without expected ref", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
      vercelEnv: "production",
    });
    expect(result.ok).toBe(true);
  });

  it("accepts Production + Production URL with matching expected ref", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
      expectedProjectRef: PRODUCTION_SUPABASE_PROJECT_REF,
      vercelEnv: "production",
    });
    expect(result.ok).toBe(true);
  });

  it("rejects Production + QA URL", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(QA_SUPABASE_PROJECT_REF),
      vercelEnv: "production",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PRODUCTION_QA_SUPABASE_FORBIDDEN");
  });

  it("accepts local QA without expected ref", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(QA_SUPABASE_PROJECT_REF),
    });
    expect(result).toEqual({
      ok: true,
      surface: "local",
      projectRef: QA_SUPABASE_PROJECT_REF,
    });
  });

  it("rejects local Production URL without expected ref", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("LOCAL_PRODUCTION_SUPABASE_REQUIRES_EXPECTED_REF");
  });

  it("detects publishable key / URL ref mismatch when JWT ref is present", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      vercelEnv: "preview",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SUPABASE_KEY_URL_REF_MISMATCH");
  });

  it("does not invent pairing guarantees for opaque non-JWT keys", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(QA_SUPABASE_PROJECT_REF),
      publishableKey: "opaque-non-jwt-key",
      secretKey: "opaque-service-role",
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      vercelEnv: "preview",
      checkSecretKey: true,
    });
    expect(result.ok).toBe(true);
  });

  it("assert throws typed isolation errors without leaking key material", () => {
    expect(() =>
      assertSupabaseDeploymentIsolation({
        supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
        publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      }),
    ).toThrow(SupabaseDeploymentIsolationError);

    try {
      assertSupabaseDeploymentIsolation({
        supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
        publishableKey: fakeKey(PRODUCTION_SUPABASE_PROJECT_REF),
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      });
    } catch (error) {
      const message = String(error);
      expect(message).not.toContain(fakeKey(PRODUCTION_SUPABASE_PROJECT_REF));
      expect(message).not.toMatch(/eyJ/);
    }
  });

  it("treats VERCEL=1 without VERCEL_ENV as deployed preview (fail closed)", () => {
    const result = evaluateSupabaseDeploymentIsolation({
      supabaseUrl: supabaseUrl(PRODUCTION_SUPABASE_PROJECT_REF),
      vercel: "1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.surface).toBe("preview");
  });

  it("keeps the shared isolation module browser-safe (no server-only / secret env reads)", () => {
    const shared = readFileSync(
      path.resolve(process.cwd(), "src/lib/env/supabase-deployment-isolation.ts"),
      "utf8",
    );
    const server = readFileSync(
      path.resolve(process.cwd(), "src/lib/env/supabase-deployment-isolation.server.ts"),
      "utf8",
    );
    expect(shared).not.toContain('import "server-only"');
    expect(shared).not.toMatch(/process\.env\.SUPABASE_SECRET_KEY/);
    expect(server).toContain('import "server-only"');
    expect(server).toMatch(/process\.env\.SUPABASE_SECRET_KEY/);
  });
});
