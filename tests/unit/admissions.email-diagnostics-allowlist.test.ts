import { describe, expect, it } from "vitest";
import {
  ADMISSION_EMAIL_DIAGNOSTIC_ALLOWLIST_MAX,
  ADMISSION_EMAIL_DIAGNOSTIC_BASELINE_RECIPIENTS,
  isDiagnosticRecipientAllowed,
  isForbiddenDiagnosticRecipientPattern,
  isValidDiagnosticRecipientEmail,
  parseDiagnosticAllowlistEnv,
  resolveDiagnosticRecipientAllowlist,
  sanitizeDiagnosticRecipientLabel,
} from "@/lib/admissions/communications/email-diagnostics-policy";

/** Exact Production env value proposed for release (not hardcoded into app). */
const PROPOSED_PRODUCTION_ALLOWLIST =
  "admission@issm.in|Internal ISSM,birthmarkbrahma@gmail.com|Gmail QA";

describe("diagnostic allowlist security", () => {
  it("always includes the ISSM baseline recipient", () => {
    const resolved = resolveDiagnosticRecipientAllowlist("");
    expect(resolved.map((e) => e.email)).toEqual([...ADMISSION_EMAIL_DIAGNOSTIC_BASELINE_RECIPIENTS]);
    expect(isDiagnosticRecipientAllowed("admission@issm.in")).toBe(true);
  });

  it("resolves the proposed Production allowlist to Internal ISSM + Gmail QA only", () => {
    const resolved = resolveDiagnosticRecipientAllowlist(PROPOSED_PRODUCTION_ALLOWLIST);
    expect(resolved).toEqual([
      {
        email: "admission@issm.in",
        label: "Internal ISSM",
        mailboxKind: "internal",
      },
      {
        email: "birthmarkbrahma@gmail.com",
        label: "Gmail QA",
        mailboxKind: "gmail",
      },
    ]);
    expect(resolved.some((e) => e.mailboxKind === "outlook")).toBe(false);
    expect(resolved.some((e) => e.mailboxKind === "yahoo")).toBe(false);
    expect(isDiagnosticRecipientAllowed("outsider@gmail.com", PROPOSED_PRODUCTION_ALLOWLIST)).toBe(
      false,
    );
  });

  it("accepts exact optional env recipients and infers mailbox kinds", () => {
    const raw = [
      "admission@issm.in|Internal ISSM",
      "qa.gmail.issm@gmail.com|Gmail QA (ISSM-controlled)",
      "qa.outlook.issm@outlook.com|Outlook QA",
      "qa.yahoo.issm@yahoo.com|Yahoo QA",
    ].join("\n");
    const resolved = resolveDiagnosticRecipientAllowlist(raw);
    expect(resolved).toHaveLength(4);
    expect(resolved.find((e) => e.email === "qa.gmail.issm@gmail.com")?.mailboxKind).toBe("gmail");
    expect(resolved.find((e) => e.email === "qa.outlook.issm@outlook.com")?.mailboxKind).toBe(
      "outlook",
    );
    expect(resolved.find((e) => e.email === "qa.yahoo.issm@yahoo.com")?.mailboxKind).toBe("yahoo");
    expect(isDiagnosticRecipientAllowed("qa.gmail.issm@gmail.com", raw)).toBe(true);
    expect(isDiagnosticRecipientAllowed("QA.Gmail.Issm@Gmail.com", raw)).toBe(true);
  });

  it("strips angle brackets from recipient labels", () => {
    expect(sanitizeDiagnosticRecipientLabel('<img src=x onerror=alert(1)>QA')).toBe(
      "img src=x onerror=alert(1)QA",
    );
    const resolved = resolveDiagnosticRecipientAllowlist(
      'qa@issm.in|<script>alert(1)</script>Internal',
    );
    const entry = resolved.find((e) => e.email === "qa@issm.in");
    expect(entry?.label).toBe("scriptalert(1)/scriptInternal");
    expect(entry?.label.includes("<")).toBe(false);
    expect(entry?.label.includes(">")).toBe(false);
  });

  it("rejects wildcards and domain opens from the env parser", () => {
    const raw = "*@gmail.com,@outlook.com,user@*,%@yahoo.com,not-an-email";
    const parsed = parseDiagnosticAllowlistEnv(raw);
    expect(parsed).toEqual([]);
    expect(isForbiddenDiagnosticRecipientPattern("*@gmail.com")).toBe(true);
    expect(isForbiddenDiagnosticRecipientPattern("@outlook.com")).toBe(true);
    expect(isValidDiagnosticRecipientEmail("user@*")).toBe(false);
    // Exact emails not present in allowlist remain forbidden.
    expect(isDiagnosticRecipientAllowed("student@college.edu", raw)).toBe(false);
    expect(isDiagnosticRecipientAllowed("random@gmail.com", raw)).toBe(false);
  });

  it("does not invent recipients missing from baseline and env", () => {
    expect(isDiagnosticRecipientAllowed("hacker@evil.test", "")).toBe(false);
    expect(isDiagnosticRecipientAllowed("", "")).toBe(false);
  });

  it("caps allowlist size", () => {
    const many = Array.from({ length: 40 }, (_, i) => `qa${i}@issm.in`).join(",");
    const resolved = resolveDiagnosticRecipientAllowlist(many);
    expect(resolved.length).toBeLessThanOrEqual(ADMISSION_EMAIL_DIAGNOSTIC_ALLOWLIST_MAX);
  });

  it("ignores comment lines in env text", () => {
    const raw = `# Gmail slot reserved
admission@issm.in|Internal
# qa.gmail@example.com|not yet approved`;
    const resolved = resolveDiagnosticRecipientAllowlist(raw);
    expect(resolved.map((e) => e.email)).toEqual(["admission@issm.in"]);
  });
});
