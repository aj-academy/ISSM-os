import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/lib/env/app-url", () => ({
  resolveAppUrl: () => "https://preview.issm.example",
}));

import { ISSM_EMAIL_LOGO_CID } from "@/lib/email/institution-email-assets";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import { plainTextToHtmlTemplate } from "@/lib/admissions/domain-event-policy";
import { renderUserWelcomeEmail } from "@/lib/email/institution-welcome-templates";
import { plainTextBodyToEmailHtml } from "@/lib/email/institution-email-layout";

const AUTH_TEMPLATE_DIR = join(process.cwd(), "docs/email/supabase-auth-templates");

describe("PR #290 branding acceptance contracts", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("email PNG asset exists with expected aspect (~1.6)", () => {
    const path = join(process.cwd(), "public/email/issm-logo.png");
    expect(existsSync(path)).toBe(true);
    const bytes = readFileSync(path);
    expect(bytes.length).toBeGreaterThan(10_000);
    expect(bytes.length).toBeLessThan(200_000);
    // PNG IHDR width/height at bytes 16-23
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    expect(width / height).toBeGreaterThan(1.5);
    expect(width / height).toBeLessThan(1.7);
  });

  it("Admissions plain-text templates become readable branded HTML with CID logo", () => {
    const body = plainTextToHtmlTemplate(
      "Dear {{lead_name}},\n\nYour application was received.\n\nRegards,\nAdmissions",
    );
    expect(body).toContain("<p>");
    expect(body.match(/<p>/g)?.length).toBeGreaterThanOrEqual(2);
    const prepared = prepareInstitutionEmail({
      bodyHtml: body.replaceAll("{{lead_name}}", "Ada"),
      institutionName: "ISSM Business School",
      previewText: "Application received",
    });
    expect(prepared.html).toContain(`cid:${ISSM_EMAIL_LOGO_CID}`);
    expect(prepared.logoAttachment?.cid).toBe(ISSM_EMAIL_LOGO_CID);
    expect(prepared.html).toContain("Ada");
    expect(prepared.html).not.toMatch(/password\s*[:=]/i);
  });

  it("staff welcome and Auth invite purposes stay distinct (no activation URL in welcome)", () => {
    const welcome = renderUserWelcomeEmail({
      recipientName: "QA Staff",
      roleLabel: "Faculty Coordinator",
      loginUrl: "https://preview.issm.example/academics/login",
      moduleLabel: "Academics",
      activationInviteSent: true,
    });
    expect(welcome.html).toMatch(/separate secure invitation email/i);
    expect(welcome.html).toContain("Open application login");
    expect(welcome.html + welcome.text).not.toMatch(/ConfirmationURL|token_hash|magic.?link/i);
    expect(welcome.attachments.length).toBeGreaterThan(0);

    const invite = readFileSync(join(AUTH_TEMPLATE_DIR, "invite.html"), "utf8");
    expect(invite).toContain("{{ .ConfirmationURL }}");
    expect(invite).toContain("{{ .Email }}");
    expect(invite).toMatch(/Accept Invitation \/ Set Password|Activate account|activation/i);
    expect(invite).toMatch(/Security message|secure account activation/i);
    expect(invite).not.toMatch(/password\s*[:=]\s*\S+/i);
  });

  it("Auth recovery/magic_link/confirm templates preserve GoTrue vars and mobile meta", () => {
    for (const file of ["magic_link.html", "confirm_signup.html", "invite.html"]) {
      const html = readFileSync(join(AUTH_TEMPLATE_DIR, file), "utf8");
      expect(html).toContain('name="viewport"');
      expect(html).toContain("{{ .ConfirmationURL }}");
      expect(html).toContain("/email/issm-logo.png");
      expect(html).toContain("REPLACE_WITH_PUBLIC_APP_ORIGIN");
      expect(html).not.toMatch(/password\s*[:=]\s*['\"]?\w+/i);
    }
    const recovery = readFileSync(join(AUTH_TEMPLATE_DIR, "recovery.html"), "utf8");
    expect(recovery).toContain('name="viewport"');
    expect(recovery).toContain("{{ .TokenHash }}");
    expect(recovery).toContain("{{ .SiteURL }}/auth/recover?");
    expect(recovery).toContain("type=recovery");
    expect(recovery).toContain("{{ .RedirectTo }}");
    expect(recovery).toContain("/email/issm-logo.png");
    expect(recovery).not.toContain("{{ .ConfirmationURL }}");
    expect(recovery).not.toMatch(/password\s*[:=]\s*['\"]?\w+/i);
  });

  it("module welcome subjects differ by module without duplicating Auth copy", () => {
    const admissions = renderUserWelcomeEmail({
      recipientName: "A",
      roleLabel: "Counsellor",
      loginUrl: "https://preview.issm.example/admissions/login",
      moduleLabel: "Admissions",
      activationInviteSent: true,
    });
    const placements = renderUserWelcomeEmail({
      recipientName: "A",
      roleLabel: "Placement Coordinator",
      loginUrl: "https://preview.issm.example/placements/login",
      moduleLabel: "Placements",
      activationInviteSent: true,
    });
    expect(admissions.subject).toContain("Admissions");
    expect(placements.subject).toContain("Placements");
    expect(admissions.subject).not.toBe(placements.subject);
    expect(admissions.html).not.toContain("{{ .ConfirmationURL }}");
  });

  it("ops alert branding uses readable escaped plain text", () => {
    const text = "Job failed.\nTemplate: OFFER_ISSUED\n\nOpen Automation → Operations.";
    const prepared = prepareInstitutionEmail({
      bodyHtml: plainTextBodyToEmailHtml(text),
      previewText: "Ops alert",
    });
    expect(prepared.html).toContain("OFFER_ISSUED");
    expect(prepared.html).toContain("<br />");
    expect(prepared.html).toContain(`cid:${ISSM_EMAIL_LOGO_CID}`);
  });
});
