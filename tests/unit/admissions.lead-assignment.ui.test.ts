import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const settingsPage = read("src/app/(protected)/admissions/settings/page.tsx");
const panel = read("src/components/admissions/lead-assignment-setup-panel.tsx");
const leadsWorkspace = read("src/components/admissions/leads-workspace.tsx");
const assignDialog = read("src/components/admissions/lead-assign-dialog.tsx");
const leadsPage = read("src/app/(protected)/admissions/leads/page.tsx");
const detail = read("src/components/admissions/lead-crm-workspace.tsx");
const detailPage = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");
const authz = read("src/server/authz/admissions.ts");

describe("admissions lead assignment UI contracts", () => {
  it("wires the assignment setup panel into settings with real settings and rules", () => {
    expect(settingsPage).toContain("AdmissionsLeadAssignmentSetupPanel");
    expect(settingsPage).toContain("getAssignmentSettings");
    expect(settingsPage).toContain("listProgrammeAssignmentRules");
    expect(settingsPage).toContain("listEligibleCounsellors");
    expect(settingsPage).toContain("canManageLeadOps");
  });

  it("exposes canManageLeadOps on the setup route guard context", () => {
    expect(authz).toContain("canManageLeadOps");
    expect(authz).toContain("guardAdmissionsSetupRoute");
  });

  it("supports mode selection, fallback mode, and programme routing rules", () => {
    expect(panel).toContain("ADMISSION_LEAD_ASSIGNMENT_MODES");
    expect(panel).toContain("ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES");
    expect(panel).toContain("Assignment mode");
    expect(panel).toContain("Fallback mode");
    expect(panel).toContain("Programme routing rules");
    expect(panel).toContain("updateAssignmentSettingsAction");
    expect(panel).toContain("upsertProgrammeAssignmentRuleAction");
    expect(panel).toContain("deactivateProgrammeAssignmentRuleAction");
    expect(panel).toContain("canManageLeadOps");
    expect(panel).not.toMatch(/dummy|mock data|fake counsellor/i);
  });

  it("adds an UNASSIGNED queue chip and bulk assignment for lead-ops managers", () => {
    expect(leadsWorkspace).toContain("UNASSIGNED");
    expect(leadsWorkspace).toContain("LeadAssignDialog");
    expect(leadsWorkspace).toContain("Unassigned");
    expect(assignDialog).toContain("bulkAssignLeadsAction");
    expect(assignDialog).toContain("useEngine");
  });

  it("requires an operator-authored reassignment reason and shows counselor context", () => {
    expect(assignDialog).toContain("Reason for Reassignment (Required)");
    expect(assignDialog).toContain("Current Counselor");
    expect(assignDialog).toContain("New Counselor");
    expect(assignDialog).toContain("Confirm Reassignment");
    expect(assignDialog).toContain("Optional Remarks");
    expect(assignDialog).not.toContain("Manual reassignment from Lead Command Desk");
    expect(leadsWorkspace).toContain("unassignedCount");
    expect(leadsWorkspace).toContain("assignedCount");
  });

  it("passes canManageLeadOps from the leads page context", () => {
    expect(leadsPage).toContain("ctx.canManageLeadOps");
  });

  it("separates Assign vs Reassign actions, blocks mixed bulk submissions, and exposes Assignment History", () => {
    const deskTable = read("src/components/admissions/lead-desk-data-table.tsx");
    expect(leadsWorkspace).toContain("Unassigned Leads");
    expect(leadsWorkspace).toContain("Assigned Leads");
    expect(leadsWorkspace).toContain("Assignment History");
    expect(leadsWorkspace).toContain("Assign {unassignedIds.length} Unassigned");
    expect(leadsWorkspace).toContain("Reassign {assignedIds.length} Assigned");
    expect(leadsWorkspace).toContain('lead.assigned_to_name ? "Reassign" : "Assign"');
    // Desk Actions column no longer has Assign text; Assigned column uses a pencil.
    expect(deskTable).toContain('lead.assigned_to_name ? "Reassign lead" : "Assign lead"');
    expect(deskTable).toContain("Pencil");
    expect(deskTable).not.toContain('{lead.assigned_to_user_id ? "Reassign" : "Assign"}');
    expect(assignDialog).toContain("Mixed selection detected");
    expect(assignDialog).toContain("process first assignments and reassignments separately");
    expect(leadsPage).toContain("listRecentAssignmentHistory");
  });

  it("shows lead assignment history and a reassign form gated by canManageLeadOps", () => {
    const timeline = read("src/lib/admissions/lead-activity-timeline.ts");
    expect(detail).toContain("buildLeadActivityEntries");
    expect(timeline).toContain("assignmentEvents.map");
    expect(detail).toContain("LeadAssignDialog");
    expect(detail).toContain("canManageLeadOps");
    expect(detailPage).toContain("listAssignmentEvents");
  });
});
