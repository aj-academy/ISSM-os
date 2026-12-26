import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLeadAdmissionJourneySteps } from "@/components/admissions/lead-admission-journey-preview";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("admissions premium Lead Profile", () => {
  const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
  const sourceCard = read("src/components/admissions/source-intelligence-card.tsx");
  const journey = read("src/components/admissions/lead-source-journey.tsx");
  const composer = read("src/components/admissions/lead-communication-composer-shell.tsx");
  const admission = read("src/components/admissions/lead-admission-journey-preview.tsx");

  it("uses shared tel/WhatsApp helpers and separates Call open from Log Call", () => {
    expect(workspace).toContain('from "@/lib/admissions/phone-links"');
    expect(workspace).toContain("admissionsTelHref");
    expect(workspace).toContain("admissionsWhatsAppChatUrl");
    expect(workspace).toMatch(/>\s*Call\s*</);
    expect(workspace).toContain("Log Call");
    expect(workspace).toContain("not a completed call");
    expect(workspace).toContain("logLeadChannelInitiationAction");
  });

  it("ships First → Latest → Closing source details in Source Intelligence popup", () => {
    expect(sourceCard).toContain("View details");
    expect(sourceCard).toContain("Source ranks"); expect(sourceCard).toContain("entry.rankLabel"); expect(sourceCard).toContain("Primary source changes");
    expect(sourceCard).toContain("Latest source");
    expect(sourceCard).toContain("Closing / conversion source");
    expect(sourceCard).toContain("Application channel");
    expect(sourceCard).toContain("setLeadClosingSourceAction");
    expect(journey).toContain("Not yet defined");
    expect(journey).toContain("Source attribution journey");
  });

  it("opens personal WhatsApp composer without Cloud API or fake delivery claims", () => {
    expect(workspace).toContain("LeadCommunicationComposerShell");
    expect(workspace).toContain("mobile={lead.mobile}");
    expect(composer).toContain("Open WhatsApp");
    expect(composer).toContain("not an institutional WhatsApp send");
    expect(composer).toContain("formatWhatsAppRecipientDisplay");
    expect(composer).not.toContain("Business messaging is not configured");
    expect(composer).not.toMatch(/Message sent|Delivery confirmed|Send successful/i);
  });

  it("shows read-only admission journey from actual lead/application state", () => {
    expect(workspace).toContain("LeadAdmissionJourneyPreview");
    expect(admission).toContain("Lead captured");
    expect(admission).toContain("No application started yet");
    const notStarted = buildLeadAdmissionJourneySteps({
      hasLead: true,
      hasApplication: false,
      status: "NEW",
    });
    expect(notStarted.find((s) => s.id === "application")?.state).toBe("not_started");
    const applied = buildLeadAdmissionJourneySteps({
      hasLead: true,
      hasApplication: true,
      status: "CONVERTED",
    });
    expect(applied.find((s) => s.id === "application")?.state).toBe("complete");
  });

  it("prioritises Next Action on mobile via CSS order", () => {
    expect(workspace).toContain("order-1 space-y-4 lg:order-2 lg:col-span-4");
    expect(workspace).toContain("order-2 space-y-4 lg:order-1 lg:col-span-8");
    expect(workspace).toContain("No follow-up scheduled");
    expect(workspace).toContain("Overdue");
  });

  it("preserves timeline paging and lifts sticky contact actions above bottom nav", () => {
    expect(workspace).toContain("Load more");
    expect(workspace).toContain("ACTIVITY_PAGE_SIZE = 30");
    expect(workspace).toContain("SourceIntelligenceCard");
    expect(workspace).toContain("issm-adm-lead-sticky-actions");
  });
});
