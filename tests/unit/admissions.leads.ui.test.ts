import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/leads-workspace.tsx");
const contactActions = read("src/components/admissions/lead-list-contact-actions.tsx");
const filterPanel = read("src/components/admissions/leads-filter-panel.tsx");
const newLeadModal = read("src/components/admissions/new-lead-modal.tsx");
const assignDialog = read("src/components/admissions/lead-assign-dialog.tsx");
const detail = read("src/components/admissions/lead-crm-workspace.tsx");
const listPage = read("src/app/(protected)/admissions/leads/page.tsx");
const detailPage = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");
const nav = read("src/lib/navigation/module-links.ts");
const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");
const commandCenter = read("src/components/admissions/command-center.tsx");
const leadsService = read("src/server/services/admissions/leads.ts");
const assignmentService = read("src/server/services/admissions/lead-assignment.ts");

describe("admissions leads UI contracts", () => {
  it("supports create flow with duplicate awareness and operational queues", () => {
    expect(newLeadModal).not.toContain("Check duplicates");
    expect(newLeadModal).not.toContain("Validation runs automatically after 10 digits.");
    expect(newLeadModal).not.toContain("Possible existing lead found");
    expect(newLeadModal).not.toContain('id="draftMobile"');
    expect(newLeadModal).toContain("Open Existing Lead");
    expect(newLeadModal).toContain("Create Lead");
    expect(newLeadModal).toContain("Possible existing lead");
    expect(newLeadModal).toContain("AdmissionsAlertDialog");
    expect(newLeadModal).toContain("digits.length === 10");
    expect(newLeadModal).toContain("onBlur");
    expect(newLeadModal).toContain("canonicalIntakeMobile");
    expect(newLeadModal).toContain("validateCreateFields");
    expect(newLeadModal).toContain("First name is required.");
    expect(newLeadModal).toContain("AdmissionsDatePicker");
    expect(newLeadModal).not.toContain('type="datetime-local"');
    expect(newLeadModal).toContain('size="xl"');
    expect(newLeadModal).toContain("rounded-[2px]");
    expect(newLeadModal).toContain('name="alternateMobile"');
    expect(newLeadModal).toContain("Alternate mobile");
    expect(newLeadModal).toContain("router.push(`/admissions/leads/${result.id}`)");
    expect(leadsService).toContain("if (data.alternateMobile) patch.alternate_mobile = data.alternateMobile");
    expect(workspace).toContain("My Leads");
    expect(workspace).toContain("Overdue");
    expect(workspace).toContain("Unassigned");
    expect(workspace).toContain("NewLeadModal");
    expect(filterPanel).toContain("AdmissionsField");
    expect(workspace).toContain("AdmissionsErrorState");
    expect(workspace).not.toMatch(/from \"@\/components\/ui\/card\"/);
    expect(workspace).not.toMatch(/dummy|mock lead|fake enquiry/i);
  });

  it("keeps command desk table actions hierarchical", () => {
    const deskTable = read("src/components/admissions/lead-desk-data-table.tsx");
    expect(workspace).not.toMatch(/>\s*Desk\s*</);
    expect(workspace).toContain("LeadDeskDataTable");
    expect(deskTable).toContain("Open Lead Desk");
    expect(deskTable).toContain("PanelRightOpen");
    expect(workspace).toContain("PanelRightOpen");
    expect(contactActions).toContain("WhatsAppBrandIcon");
    expect(contactActions).toContain("Mail");
    expect(contactActions).toContain("Smartphone");
    expect(contactActions).toContain("tel:");
    expect(workspace).toContain("LeadListContactActions");
    expect(workspace).toContain("LeadRowMoreMenu");
    expect(deskTable).toContain("LeadListContactActions");
    expect(deskTable).toContain("LeadRowMoreMenu");
    const moreMenu = read("src/components/admissions/lead-row-more-menu.tsx");
    expect(moreMenu).toContain("LeadDeleteDialog");
    expect(moreMenu).toContain("Delete");
    expect(moreMenu).toContain("canManageLeads");
    expect(moreMenu).toContain("canDelete");
    expect(workspace).toContain("LeadDeleteDialog");
    expect(workspace).toContain("handleBulkDeleteOpen");
    const leadsActions = read("src/server/actions/admissions-leads.ts");
    expect(leadsActions).toContain("deleteLeadAction");
    expect(leadsActions).toContain("bulkDeleteLeadsAction");
    expect(workspace).toContain("leadListJourney");
    expect(workspace).toContain("formatLeadListSource");
    expect(workspace).toContain("stickyHeader");
    expect(workspace).toContain("No leads match these filters");
    expect(workspace).toContain("No leads yet");
    expect(workspace).toContain("Failed loads must never paint as a successful zero-record empty state");
    expect(workspace).toContain("loadError ? null : isBusy && liveLeads.length === 0");
    expect(workspace).toContain("fetchLeadDeskPageClient");
    expect(workspace).toContain("goToDeskPage");
    expect(workspace).toContain("min-[1025px]:hidden");
    expect(contactActions).toContain("WhatsApp");
    expect(workspace).not.toMatch(/title="Call"\s*>\s*Call\s*</);
    expect(workspace).not.toMatch(/title="WhatsApp"\s*>\s*WhatsApp\s*</);
  });

  it("supports permission-safe single and bulk assignment UI", () => {
    expect(workspace).toContain("LeadAssignDialog");
    expect(workspace).toContain("canManageLeadOps");
    expect(assignDialog).toContain("assignLeadAction");
    expect(assignDialog).toContain("reassignLeadAction");
    expect(assignDialog).toContain("bulkAssignLeadsAction");
    expect(assignDialog).toContain("Assign Lead");
    expect(assignDialog).toContain("Reassign Lead");
    expect(assignDialog).toContain("assigned_lead_count");
    expect(assignDialog).toContain("Search team member");
    expect(leadsService).toContain("assertCanSetLeadOwner");
    expect(assignmentService).toContain("bulkAssignLeads");
    expect(listPage).toContain("Promise.allSettled");
    expect(listPage).toContain("queueCountsUnavailable");
    expect(listPage).toContain("listLeads");
    expect(listPage).toContain("skipAttribution: true");
    expect(listPage).toContain("skipCount: true");
    expect(listPage).toContain("bootstrapClient");
    expect(listPage).not.toContain("query.page + 1");
    expect(listPage).toContain("prefetchDeskPage");
    expect(listPage).toContain("desk-bootstrap");
    expect(listPage).not.toContain("countLeadQueues");
    expect(listPage).not.toContain("LeadQueueSummaryCardsStreamed");
    expect(listPage).toContain("Suspense");
    expect(listPage).toContain("AdmissionsLeadsWorkspaceLoader");
    const bootstrapRoute = read("src/app/api/admissions/leads/desk-bootstrap/route.ts");
    expect(bootstrapRoute).toContain("countLeadQueues");
    expect(leadsService).toContain("LEAD_DESK_PAGE_SELECT");
    expect(leadsService).toContain("hydrateLeadDeskPageRows");
    expect(leadsService).toContain("isServiceRoleConfigured");
    expect(leadsService).toContain("const useServiceList = isServiceRoleConfigured()");
    expect(leadsService).toContain("createServiceRoleClient()");
    expect(leadsService).not.toContain("const useServiceList = false");
    expect(leadsService).toContain("loadActorScopeContext");
    expect(leadsService).toContain("countLeadQueuesByIndexedHeadCounts");
    expect(leadsService).toContain(
      "scope_id.is.null,scope_id.in.(${realScopeIds.join(\",\")})",
    );
    expect(leadsService).toContain('count: "exact"');
    expect(workspace).toContain("queueCountsUnavailable");
    expect(read("src/components/admissions/lead-queue-cards.tsx")).toContain(
      "queueCountsUnavailable",
    );
    expect(workspace).toContain("queueSummarySlot");
    expect(workspace).toContain("LeadDeskQueueCountsSyncProvider");
    expect(leadsService).toContain("Never coerce a failed count query into a genuine zero");
    expect(leadsService).toContain('count: "exact"');
    expect(leadsService).toContain("totalExact");
    expect(leadsService).toContain("has-more heuristic");
    expect(leadsService).toContain("Two waves instead of seven concurrent exact counts");
    expect(leadsService).toContain("includeWorkloadCounts");
    expect(leadsService).toContain("isPostgresStatementTimeout");
    expect(leadsService).toContain("isTransientUpstreamTimeout");
    expect(leadsService).toContain(
      "Only SQLSTATE 57014 / explicit statement cancellation — never generic fetch \"timeout\".",
    );
    expect(leadsService).toContain(
      "Leads could not be loaded because the connection timed out. Please retry.",
    );
    expect(leadsService).toContain("Successful empty reads must surface as empty-state UI");
  });

  it("supports follow-up logging and conversion with applicant reuse", () => {
    expect(detail).toContain("Add follow-up");
    expect(detail).toContain("Use existing applicant");
    expect(detail).toContain("Create new applicant");
    expect(detail).toContain("Convert lead");
    expect(detail).toContain("Open Application");
    expect(detail).toContain("Awarding University");
    expect(detail).toContain("awardingUniversityId");
    expect(detail).toContain(
      "No awarding university is configured for this programme offering.",
    );
    expect(detail).toContain('hash === "#lead-convert"');
    expect(detail).toContain('setModal({ kind: "convert" })');
    expect(detail).toContain("Admissions Setup");
    expect(detailPage).toContain("listActiveOfferingUniversityOptions");
    expect(leadsService).toContain("p_awarding_university_id");
  });

  it("wires protected routes, navigation and dashboard counts", () => {
    expect(listPage).toContain("guardAdmissionsStaffRoute");
    expect(listPage).toContain("deskData");
    expect(listPage).toContain("loadLeadWorkspaceDeskData");
    expect(detailPage).toContain("getLead");
    expect(nav).toContain('href: "/admissions/leads"');
    expect(nav).toContain('label: "Leads"');
    expect(nav).toContain('href: "/admissions/calls"');
    expect(dashboard).toContain("DashboardMetricsPanel");
    expect(commandCenter).toContain("/admissions/leads");
    expect(workspace).toContain("Lead Command Desk");
    expect(workspace).toContain("AdmissionsLeadWorkspaceDrawer");
    expect(workspace).toContain('set("desk"');
    expect(workspace).toContain("fetchLeadDeskDrawerClient");
  });
});
