import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("WhatsApp composer capability (no simulated send)", () => {
  it("exposes a public-safe channel readiness helper without returning secrets", () => {
    const channels = read("src/server/services/admissions/communications/channels.ts");
    expect(channels).toContain("export async function getWhatsAppComposerCapability");
    expect(channels).toContain('eq("channel", "WHATSAPP")');
    expect(channels).toContain("secrets_configured");
    expect(channels).not.toMatch(
      /getWhatsAppComposerCapability[\s\S]{0,800}loadCommunicationChannelSecrets/,
    );
    expect(channels).not.toMatch(
      /getWhatsAppComposerCapability[\s\S]{0,400}decryptSecretPayload/,
    );
  });

  it("keeps Cloud API capability helper for automation while personal composer uses wa.me", () => {
    const page = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");
    const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
    const composer = read("src/components/admissions/lead-communication-composer-shell.tsx");
    expect(page).toContain("getWhatsAppComposerCapability");
    expect(page).toContain("whatsAppProviderConfigured={whatsAppProviderConfigured}");
    expect(workspace).toContain("mobile={lead.mobile}");
    expect(composer).toContain("Open WhatsApp");
    expect(composer).toContain("whatsappHref");
    expect(composer).not.toContain("Send unavailable");
    expect(composer).not.toContain("Business messaging is not configured");
  });

  it("documents My Work route loading skeleton", () => {
    const loading = read("src/app/(protected)/admissions/work/loading.tsx");
    expect(loading).toContain("AdmissionsRoutePending");
    expect(loading).toContain("Opening work queue");
  });
});
