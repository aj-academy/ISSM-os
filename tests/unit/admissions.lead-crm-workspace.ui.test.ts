import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
const detail = read("src/components/admissions/lead-detail.tsx");

describe("admissions lead CRM workspace UI contract", () => {
  it("keeps AdmissionsLeadDetail as a thin wrapper around LeadCrmWorkspace", () => {
    expect(detail).toContain("export function AdmissionsLeadDetail");
    expect(detail).toContain("LeadCrmWorkspace");
    expect(detail).not.toContain("useActionState");
    expect(detail.split("\n").length).toBeLessThan(40);
  });

  it("renders the CRM tabs and the Lead Intelligence column in a 12-col layout", () => {
    for (const label of ["Activity", "Follow-ups", "Calls", "Tasks", "Application", "Lead Intelligence"]) {
      expect(workspace).toContain(label);
    }
    expect(workspace).toContain("lg:grid-cols-12");
    expect(workspace).toContain("lg:col-span-8");
    expect(workspace).toContain("lg:col-span-4");
    expect(workspace).toContain('useState<CrmTab>("activity")');
    expect(workspace).toContain('role="tablist"');
  });

  it("opens forms from modal CTAs instead of permanent forms", () => {
    for (const cta of ["Add Follow-up", "Log Call", "Record Call Outcome", "Create Task", "Add Note"]) {
      expect(workspace).toContain(cta);
    }
    expect(workspace).toContain("AdmissionsModal");
    expect(workspace).toContain("LeadAssignDialog");
    expect(workspace).toContain("setModal({ kind:");
    // Old always-visible card titles must not return.
    expect(workspace).not.toMatch(/<CardTitle>\s*(Follow-ups|Calls|Tasks|CRM actions|Reassign lead)/);
    expect(workspace).not.toContain("CardTitle");
  });

  it("keeps Source Intelligence and opens primary-source edit in a modal", () => {
    expect(workspace).toContain("SourceIntelligenceCard");
    expect(workspace).toContain("buildSourceIntelligenceView");
    expect(workspace).toContain("canManageLeadSources");
    expect(workspace).toContain('kind: "primary-source"');
    expect(workspace).toContain("PrimarySourceModal");
    expect(workspace).toContain("Change primary source"); expect(workspace).toContain("changeLeadPrimarySourceAction"); expect(workspace).toContain("canChangePrimary={canManageLeadSources}");
  });

  it("provides header quick actions, channel logging and a mobile sticky bar", () => {
    expect(workspace).toContain("logLeadChannelInitiationAction");
    expect(workspace).toContain("admissionsWhatsAppChatUrl");
    expect(workspace).toContain("admissionsTelHref");
    expect(workspace).toContain("mailto:");
    expect(workspace).toContain("Open Email");
    expect(workspace).toContain("WhatsApp");
    expect(workspace).toContain("issm-adm-lead-sticky-actions");
    expect(workspace).toContain("lg:hidden");
    expect(workspace).toContain("Not Applied");
    expect(workspace).toContain("Admission Outcome");
    expect(workspace).toContain("Not Confirmed");
    expect(workspace).toContain("LeadAdmissionJourneyPreview");
    expect(workspace).toContain("LeadCommunicationComposerShell");
  });

  it("reuses the merged timeline aggregation with filters and load-more paging", () => {
    const timeline = read("src/lib/admissions/lead-activity-timeline.ts");
    expect(workspace).toContain("buildLeadActivityEntries");
    for (const source of [
      "assignmentEvents.map",
      "followups",
      "calls.map",
      "tasks.map",
      "sourceAttributions.map",
      "FOLLOW_UP_RESCHEDULED",
    ]) {
      expect(timeline).toContain(source);
    }
    expect(workspace).toContain("Clear filters"); expect(workspace).toMatch(/function clearFilters\(\)[\s\S]*?setDatePreset\("all"\)[\s\S]*?setKindFilter\(\[\]\)[\s\S]*?resetPaging\(\)/);
    expect(workspace).toContain("Load more");
    expect(workspace).toContain("ACTIVITY_PAGE_SIZE = 30");
  });
});
