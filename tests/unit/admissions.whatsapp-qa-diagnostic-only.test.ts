import { describe, expect, it } from "vitest";
import {
  ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID,
  evaluateWhatsAppQaDiagnosticOnlySend,
  isWhatsAppQaDiagnosticOnlyModeActive,
  parseExplicitEnvTrue,
} from "@/lib/admissions/communications/whatsapp-qa-diagnostic-only-policy";
import { ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE } from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import { QA_SUPABASE_PROJECT_REF } from "@/lib/env/supabase-deployment-isolation";

const QA_URL = `https://${QA_SUPABASE_PROJECT_REF}.supabase.co`;
const PROD_URL = "https://ulfpefapjpglqrqbmgxp.supabase.co";
const HANDSET = "919876543210";
const ALLOWLIST_ONE = `+${HANDSET}|Lab`;

describe("WhatsApp QA diagnostic-only mode activation", () => {
  it("defaults disabled", () => {
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "",
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: QA_URL,
      }),
    ).toBe(false);
    expect(parseExplicitEnvTrue(undefined)).toBe(false);
  });

  it("activates only for explicit true + QA expected ref + QA URL + non-production surface", () => {
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "true",
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: QA_URL,
      }),
    ).toBe(true);
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "yes",
        vercelEnv: null,
        vercel: null,
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: QA_URL,
      }),
    ).toBe(true);
  });

  it("fail-closed on Production Vercel even when flag is true", () => {
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "true",
        vercelEnv: "production",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: QA_URL,
      }),
    ).toBe(false);
  });

  it("fail-closed when expected ref or URL is not QA", () => {
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "true",
        vercelEnv: "preview",
        expectedProjectRef: "ulfpefapjpglqrqbmgxp",
        supabaseUrl: QA_URL,
      }),
    ).toBe(false);
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "true",
        vercelEnv: "preview",
        expectedProjectRef: QA_SUPABASE_PROJECT_REF,
        supabaseUrl: PROD_URL,
      }),
    ).toBe(false);
    expect(
      isWhatsAppQaDiagnosticOnlyModeActive({
        modeFlag: "true",
        vercelEnv: "preview",
        expectedProjectRef: "",
        supabaseUrl: QA_URL,
      }),
    ).toBe(false);
  });
});

describe("WhatsApp QA diagnostic-only send gate", () => {
  const baseOk = {
    modeActive: true,
    triggerSource: "DIAGNOSTIC",
    templateCode: ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE,
    phoneNumberId: ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID,
    recipientMobile: `+${HANDSET}`,
    allowlistEnv: ALLOWLIST_ONE,
  };

  it("no-ops when mode inactive (Production behavior unchanged)", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      modeActive: false,
      triggerSource: "MANUAL",
      templateCode: "WA_JOURNEY_NEW_LEAD_ACK",
      recipientMobile: "+911111111111",
    });
    expect(result).toEqual({ allowed: true, modeActive: false });
  });

  it("allows the single approved diagnostic send", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend(baseOk);
    expect(result.allowed).toBe(true);
    if (result.allowed) expect(result.modeActive).toBe(true);
  });

  it("blocks session messages", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      isSessionMessage: true,
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe("SESSION_MESSAGE_BLOCKED");
  });

  it("blocks manual / inbox / automation / journey trigger sources", () => {
    for (const triggerSource of ["MANUAL", "AUTOMATION", "SYSTEM", ""]) {
      const result = evaluateWhatsAppQaDiagnosticOnlySend({ ...baseOk, triggerSource });
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.reason).toBe("NON_DIAGNOSTIC_BLOCKED");
    }
  });

  it("blocks wrong template code", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      templateCode: "WA_JOURNEY_NEW_LEAD_ACK",
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe("WRONG_TEMPLATE_CODE");
  });

  it("blocks wrong Meta phone number id", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      phoneNumberId: "999999999999999",
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe("WRONG_PHONE_NUMBER_ID");
  });

  it("blocks when allowlist is empty or has more than one entry", () => {
    expect(
      evaluateWhatsAppQaDiagnosticOnlySend({ ...baseOk, allowlistEnv: "" }).allowed,
    ).toBe(false);
    const multi = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      allowlistEnv: `${ALLOWLIST_ONE},+441234567890|Other`,
    });
    expect(multi.allowed).toBe(false);
    if (!multi.allowed) expect(multi.reason).toBe("ALLOWLIST_NOT_EXACTLY_ONE");
  });

  it("blocks wrong recipient even when allowlist has exactly one entry", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      recipientMobile: "+911111111111",
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe("RECIPIENT_NOT_ALLOWLISTED");
  });

  it("marks denials as non-retryable", () => {
    const result = evaluateWhatsAppQaDiagnosticOnlySend({
      ...baseOk,
      triggerSource: "MANUAL",
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.retryable).toBe(false);
      expect(result.category).toBe("QA_DIAGNOSTIC_ONLY_BLOCKED");
    }
  });
});

describe("source coverage markers", () => {
  it("keeps diagnostic template code and approved test phone id stable", () => {
    expect(ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE).toBe("WHATSAPP_LIVE_QA");
    expect(ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID).toBe("108251455562492");
  });
});
