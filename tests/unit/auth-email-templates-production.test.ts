import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(process.cwd(), "docs/email/supabase-auth-templates");

describe("Production Auth email templates", () => {
  it("ships Production invite/recovery with one.issm.in logo and no localhost", () => {
    const invite = readFileSync(join(ROOT, "production/invite.html"), "utf8");
    const recovery = readFileSync(join(ROOT, "production/recovery.html"), "utf8");
    for (const html of [invite, recovery]) {
      expect(html).toContain("https://one.issm.in/email/issm-logo.png");
      expect(html).toContain("{{ .Email }}");
      expect(html).toContain("ISSM Business School");
      expect(html).not.toMatch(/https?:\/\/localhost|https?:\/\/127\.0\.0\.1/i);
      expect(html).not.toMatch(/https?:\/\/[^\s"']*vercel\.app/i);
      expect(html).not.toMatch(/password\s*[:=]\s*\S+/i);
    }
    expect(invite).toContain("{{ .ConfirmationURL }}");
    expect(invite).toContain("Accept Invitation / Set Password");
    expect(invite).toMatch(/Activate Your ISSM Account/i);
    // Recovery is TokenHash → /auth/recover (cross-browser; no ConfirmationURL/PKCE).
    expect(recovery).toContain("{{ .TokenHash }}");
    expect(recovery).toContain("{{ .SiteURL }}/auth/recover?");
    expect(recovery).toContain("type=recovery");
    expect(recovery).toContain("redirect_to={{ .RedirectTo }}");
    expect(recovery).not.toContain("{{ .ConfirmationURL }}");
  });

  it("keeps shared placeholder templates for non-Production operators", () => {
    expect(existsSync(join(ROOT, "invite.html"))).toBe(true);
    const shared = readFileSync(join(ROOT, "invite.html"), "utf8");
    expect(shared).toContain("REPLACE_WITH_PUBLIC_APP_ORIGIN");
    expect(shared).toContain("{{ .ConfirmationURL }}");
  });

  it("ships QA-only TokenHash recovery for localhost callback (not Production)", () => {
    const qaRecovery = readFileSync(join(ROOT, "qa/recovery.html"), "utf8");
    expect(qaRecovery).toContain("{{ .TokenHash }}");
    expect(qaRecovery).toContain("type=recovery");
    expect(qaRecovery).toContain("http://localhost:3099/auth/callback?token_hash=");
    expect(qaRecovery).toContain("%2Freset-password%3Fmodule%3DACADEMICS");
    expect(qaRecovery).not.toContain("{{ .ConfirmationURL }}");
    expect(qaRecovery).not.toMatch(/https?:\/\/one\.issm\.in/i);
  });
});
