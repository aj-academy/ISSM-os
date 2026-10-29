import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/env/app-url", () => ({
  resolveAppUrl: () => "https://app.issm.example",
}));

import {
  INSTITUTION_EMAIL_MARKER,
  ISSM_EMAIL_LOGO_PUBLIC_PATH,
} from "@/lib/email/institution-branding";
import {
  emailActionButtonHtml,
  isAlreadyInstitutionBranded,
  wrapInstitutionEmailHtml,
} from "@/lib/email/institution-email-layout";
import {
  renderStudentWelcomeEmail,
  renderUserWelcomeEmail,
} from "@/lib/email/institution-welcome-templates";
import { resolveInstitutionEmailLogoUrl } from "@/lib/email/institution-branding-url";
import { ISSM_EMAIL_LOGO_CID } from "@/lib/email/institution-email-assets";

describe("institution email branding", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves an absolute HTTPS logo URL for email clients", () => {
    expect(resolveInstitutionEmailLogoUrl()).toBe(
      `https://app.issm.example${ISSM_EMAIL_LOGO_PUBLIC_PATH}`,
    );
  });

  it("wraps body HTML with logo, marker, and table layout under 600px", () => {
    const html = wrapInstitutionEmailHtml({
      bodyHtml: "<p>Hello Ada</p>",
      institutionName: "ISSM Business School",
      previewText: "Hello Ada",
    });
    expect(html).toContain(INSTITUTION_EMAIL_MARKER);
    expect(html).toContain(`src="https://app.issm.example${ISSM_EMAIL_LOGO_PUBLIC_PATH}"`);
    expect(html).toContain('alt="ISSM Business School logo"');
    expect(html).toContain("max-width:600px");
    expect(html).toContain("Hello Ada");
    expect(html).not.toMatch(/localhost/i);
    expect(isAlreadyInstitutionBranded(html)).toBe(true);
  });

  it("prepareInstitutionEmail prefers CID logo attachment when asset exists", async () => {
    const { prepareInstitutionEmail } = await import("@/lib/email/prepare-institution-email");
    const prepared = prepareInstitutionEmail({ bodyHtml: "<p>CID check</p>" });
    expect(prepared.logoAttachment?.cid).toBe(ISSM_EMAIL_LOGO_CID);
    expect(prepared.html).toContain(`cid:${ISSM_EMAIL_LOGO_CID}`);
  });

  it("does not double-wrap already branded HTML", () => {
    const once = wrapInstitutionEmailHtml({ bodyHtml: "<p>One</p>" });
    const twice = wrapInstitutionEmailHtml({ bodyHtml: once });
    expect(twice).toBe(once);
  });

  it("injects institutional logo into staff-authored full HTML documents", () => {
    const custom = "<!DOCTYPE html><html><body><p>Custom body</p></body></html>";
    const html = wrapInstitutionEmailHtml({ bodyHtml: custom, logoSrc: "cid:issm-institution-logo" });
    expect(html).toContain(INSTITUTION_EMAIL_MARKER);
    expect(html).toContain("cid:issm-institution-logo");
    expect(html).toContain("Custom body");
    expect(html.match(/<!DOCTYPE html>/gi)?.length).toBe(1);
  });

  it("omits invented support contacts and includes configured ones only", () => {
    const without = wrapInstitutionEmailHtml({ bodyHtml: "<p>Hi</p>" });
    expect(without).not.toMatch(/mailto:/i);

    vi.stubEnv("SUPPORT_EMAIL", "help@issm.example");
    const withSupport = wrapInstitutionEmailHtml({ bodyHtml: "<p>Hi</p>" });
    expect(withSupport).toContain("mailto:help@issm.example");
  });

  it("renders staff welcome without passwords or activation secrets", () => {
    const email = renderUserWelcomeEmail({
      recipientName: "Ada Lovelace",
      roleLabel: "Faculty",
      loginUrl: "https://app.issm.example/academics/login",
      moduleLabel: "Academics",
      activationInviteSent: true,
    });
    expect(email.html).toContain(INSTITUTION_EMAIL_MARKER);
    expect(email.html).toContain("Ada Lovelace");
    expect(email.html).toContain("Faculty");
    expect(email.attachments.length).toBeGreaterThan(0);
    expect(email.html).toContain(`cid:${ISSM_EMAIL_LOGO_CID}`);
    expect(email.text).toContain("Login: https://app.issm.example/academics/login");
    expect(email.html + email.text).not.toMatch(/password\s*[:=]/i);
    expect(email.html + email.text).not.toMatch(/magic.?link/i);
  });

  it("student welcome does not claim login when auth is not ready", () => {
    const pending = renderStudentWelcomeEmail({
      studentName: "Ravi",
      programmeName: "MBA",
      batchName: "2026",
      authAccountReady: false,
      portalUrl: "https://app.issm.example/academics/login",
    });
    expect(pending.html).toContain("does not grant login access");
    expect(pending.html).not.toContain("Open student portal");

    const ready = renderStudentWelcomeEmail({
      studentName: "Ravi",
      programmeName: "MBA",
      authAccountReady: true,
      portalUrl: "https://app.issm.example/academics/student",
    });
    expect(ready.html).toContain("Open student portal");
    expect(ready.html + ready.text).not.toMatch(/password\s*[:=]/i);
  });

  it("action buttons use accessible anchor markup", () => {
    const btn = emailActionButtonHtml("Continue", "https://app.issm.example/admissions/login");
    expect(btn).toContain('href="https://app.issm.example/admissions/login"');
    expect(btn).toContain("Continue");
  });
});
