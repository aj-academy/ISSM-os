import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/leads-workspace.tsx");
const detail = read("src/components/admissions/lead-detail.tsx");
const listPage = read("src/app/(protected)/admissions/leads/page.tsx");
const detailPage = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");
const nav = read("src/lib/navigation/module-links.ts");
const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");
const commandCenter = read("src/components/admissions/command-center.tsx");

describe("admissions leads UI contracts", () => {
  it("supports create flow with duplicate awareness and operational queues", () => {
    expect(workspace).toContain("Check duplicates");
    expect(workspace).toContain("Open existing lead");
    expect(workspace).toContain("My Leads");
    expect(workspace).toContain("Overdue");
    expect(workspace).toContain("Create lead");
    expect(workspace).toContain("AdmissionsSectionCard");
    expect(workspace).toContain("AdmissionsField");
    expect(workspace).toContain("AdmissionsErrorState");
    expect(workspace).not.toMatch(/from \"@\/components\/ui\/card\"/);
    expect(workspace).not.toMatch(/dummy|mock lead|fake enquiry/i);
  });

  it("keeps command desk table actions hierarchical", () => {
    expect(workspace).toContain("Desk");
    expect(workspace).toContain("Call");
    expect(workspace).toContain("LeadRowMoreMenu");
    expect(workspace).toContain("stickyHeader");
    expect(workspace).toContain("No leads match these filters");
  });

  it("supports follow-up logging and conversion with applicant reuse", () => {
    expect(detail).toContain("Add follow-up");
    expect(detail).toContain("Use existing applicant");
    expect(detail).toContain("Create new applicant");
    expect(detail).toContain("Convert lead");
    expect(detail).toContain("Open application");
  });

  it("wires protected routes, navigation and dashboard counts", () => {
    expect(listPage).toContain("guardAdmissionsStaffRoute");
    expect(listPage).toContain("deskData");
    expect(listPage).toContain("loadDeskData");
    expect(detailPage).toContain("getLead");
    expect(nav).toContain('href: "/admissions/leads"');
    expect(nav).toContain('label: "Leads"');
    expect(nav).toContain('href: "/admissions/calls"');
    expect(dashboard).toContain("getAdmissionsCommandCenterMetrics");
    expect(commandCenter).toContain("/admissions/leads");
    expect(workspace).toContain("Lead Command Desk");
    expect(workspace).toContain("AdmissionsLeadWorkspaceDrawer");
    expect(workspace).toContain("desk=");
  });
});
