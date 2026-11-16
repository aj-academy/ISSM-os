import { describe, expect, it } from "vitest";
import {
  assertWhatsAppQaDiagnosticRuntimeStatusSafe,
  buildWhatsAppQaDiagnosticRuntimeStatus,
  canExposeWhatsAppQaDiagnosticRuntimeStatus,
  normalizeDeploymentSha,
  resolveExpectedWhatsAppQaTestPhoneMatch,
  resolveWhatsAppQaAllowlistCount,
  resolveWhatsAppQaDiagnosticModeActiveForStatus,
} from "@/lib/admissions/communications/whatsapp-qa-diagnostic-runtime-status-policy";
import { ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID } from "@/lib/admissions/communications/whatsapp-qa-diagnostic-only-policy";
import { QA_SUPABASE_PROJECT_REF } from "@/lib/env/supabase-deployment-isolation";

const QA_URL = `https://${QA_SUPABASE_PROJECT_REF}.supabase.co`;
const PROD_URL = "https://ulfpefapjpglqrqbmgxp.supabase.co";

describe("canExposeWhatsAppQaDiagnosticRuntimeStatus", () => {
  it("allows Preview + QA expected ref + QA URL", () => {
    const result = canExposeWhatsAppQaDiagnosticRuntimeStatus({
      vercelEnv: "preview",
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      supabaseUrl: QA_URL,
    });
    expect(result.allowed).toBe(true);
  });

  it("denies Production even with QA refs and mode flag identity", () => {
    const result = canExposeWhatsAppQaDiagnosticRuntimeStatus({
      vercelEnv: "production",
      expectedProjectRef: QA_SUPABASE_PROJECT_REF,
      supabaseUrl: QA_URL,
    });
    expect(result).toEqual({ allowed: false, surface: "production" });
  });

  it("denies non-QA expected ref or Production URL", () => {
    expect(
      canExposeWhatsAppQaDiagnosticRuntimeStatus({
        vercelEnv: "preview",
        expectedProjectRef: "ulfpefapjpglqrqbmgxp",
        supabaseUrl: QA_URL,
      }).allowed,
    ).toBe(false);
    expect(
      canExposeWhatsAppQaDiagnosticRuntimeStatus({
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: PROD_URL,
      }).allowed,
    ).toBe(false);
  });
});

describe("runtime status field builders", () => {
  it("reports diagnostic mode via the same activation policy as the send gate", () => {
    expect(
      resolveWhatsAppQaDiagnosticModeActiveForStatus({
        modeFlag: "true",
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: QA_URL,
      }),
    ).toBe(true);
    expect(
      resolveWhatsAppQaDiagnosticModeActiveForStatus({
        modeFlag: "true",
        vercelEnv: "production",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: QA_URL,
      }),
    ).toBe(false);
  });

  it("counts allowlist entries without returning numbers", () => {
    expect(resolveWhatsAppQaAllowlistCount("")).toBe(0);
    expect(resolveWhatsAppQaAllowlistCount("+919876543210|Lab")).toBe(1);
    expect(resolveWhatsAppQaAllowlistCount("+919876543210|A,+441234567890|B")).toBe(2);
  });

  it("matches only the approved QA TEST phone number id", () => {
    expect(
      resolveExpectedWhatsAppQaTestPhoneMatch(ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID),
    ).toBe(true);
    expect(resolveExpectedWhatsAppQaTestPhoneMatch("999")).toBe(false);
  });

  it("normalizes deployment SHA and rejects non-hex values", () => {
    expect(normalizeDeploymentSha("4df1b16c251426504095aad620b9746e1c3dd9f5")).toBe(
      "4df1b16c251426504095aad620b9746e1c3dd9f5",
    );
    expect(normalizeDeploymentSha("4DF1B16C")).toBe("4df1b16c");
    expect(normalizeDeploymentSha("not-a-sha")).toBeNull();
    expect(normalizeDeploymentSha("")).toBeNull();
  });

  it("builds the exact safe payload shape", () => {
    const payload = buildWhatsAppQaDiagnosticRuntimeStatus({
      diagnosticModeActive: true,
      allowlistCount: 1,
      expectedTestPhoneMatch: true,
      liveEnabled: false,
      journeysEnabledCount: 0,
      deploymentSha: "4df1b16c251426504095aad620b9746e1c3dd9f5",
    });
    expect(payload).toEqual({
      diagnostic_mode_active: true,
      allowlist_count: 1,
      expected_test_phone_match: true,
      live_enabled: false,
      journeys_enabled_count: 0,
      deployment_sha: "4df1b16c251426504095aad620b9746e1c3dd9f5",
    });
    expect(() => assertWhatsAppQaDiagnosticRuntimeStatusSafe(payload)).not.toThrow();
    expect(JSON.stringify(payload)).not.toMatch(/\+\d{8,}/);
  });

  it("rejects unexpected keys", () => {
    expect(() =>
      assertWhatsAppQaDiagnosticRuntimeStatusSafe({
        diagnostic_mode_active: true,
        allowlist_count: 1,
        expected_test_phone_match: true,
        live_enabled: false,
        journeys_enabled_count: 0,
        deployment_sha: null,
        // @ts-expect-error intentional leak probe
        allowlist: "+919876543210",
      }),
    ).toThrow(/Unexpected runtime status key/);
  });
});
