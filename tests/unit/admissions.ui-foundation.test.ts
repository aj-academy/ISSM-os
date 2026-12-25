import { describe, expect, it } from "vitest";
import { getAdmissionsNavLinks, resolveAdmissionsNavProfile } from "@/lib/navigation/module-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { deriveApplicationLifecycleStages } from "@/lib/admissions/lifecycle-stages";
import type {
  AdmissionApplicationAssessmentPanel,
  AdmissionApplicationConfirmationPanel,
  AdmissionApplicationDetail,
  AdmissionApplicationHandoverPanel,
  AdmissionApplicationInterviewPanel,
  AdmissionApplicationOfferPanel,
  AdmissionApplicationSelectionPanel,
  AdmissionDocumentCompleteness,
  AdmissionEligibilityReviewDetail,
} from "@/types/admissions";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions UI foundation — navigation", () => {
  it("groups Admissions sidebar links and hides management by role", () => {
    const staff = getAdmissionsNavLinks(false, false, "Counsellor");
    expect(staff.map((l) => l.key)).toContain("dashboard");
    expect(staff.map((l) => l.key)).toContain("leads");
    expect(staff.map((l) => l.key)).toContain("work");
    expect(staff.map((l) => l.key)).toContain("calls");
    expect(staff.map((l) => l.key)).toContain("applications");
    expect(staff.map((l) => l.key)).toContain("counselling");
    expect(staff.map((l) => l.key)).toContain("fees");
    expect(staff.map((l) => l.key)).toContain("selected");
    expect(staff.find((l) => l.key === "dashboard")?.group).toBe("Overview");
    expect(staff.find((l) => l.key === "leads")?.group).toBe("CRM");
    expect(staff.find((l) => l.key === "work")?.label).toBe("Follow-ups / My Work");
    expect(staff.find((l) => l.key === "calls")?.label).toBe("Calls / Activities");
    expect(staff.find((l) => l.key === "work")?.group).toBe("CRM");
    expect(staff.find((l) => l.key === "applications")?.group).toBe("Admissions Process");
    expect(staff.find((l) => l.key === "counselling")?.group).toBe("Admissions Process");
    expect(staff.find((l) => l.key === "counselling")?.href).toBe("/admissions/counselling");
    expect(staff.find((l) => l.key === "fees")?.group).toBe("Admissions Process");
    expect(staff.find((l) => l.key === "fees")?.href).toBe("/admissions/fees");
    expect(staff.find((l) => l.key === "fees")?.label).toBe("Fee Discussion");
    expect(staff.find((l) => l.key === "selected")?.group).toBe("Admissions Process");
    expect(staff.find((l) => l.key === "selected")?.href).toBe("/admissions/selected");
    expect(staff.find((l) => l.key === "selected")?.label).toBe("Selected Students");
    const counsellingIdx = staff.findIndex((l) => l.key === "counselling");
    const feesIdx = staff.findIndex((l) => l.key === "fees");
    const selectedIdx = staff.findIndex((l) => l.key === "selected");
    expect(feesIdx).toBe(counsellingIdx + 1);
    expect(selectedIdx).toBe(feesIdx + 1);

    const adminNav = getAdmissionsNavLinks(true, true, "Admin");
    const adminSelectedIdx = adminNav.findIndex((l) => l.key === "selected");
    const adminConfirmedIdx = adminNav.findIndex((l) => l.key === "confirmed");
    expect(adminSelectedIdx).toBeGreaterThan(-1);
    expect(adminSelectedIdx).toBeLessThan(adminConfirmedIdx);
    // Counsellors no longer receive the Operations group (Imports / Integrations / Automation / Reports).
    expect(staff.some((l) => l.key === "imports")).toBe(false);
    expect(staff.some((l) => l.key === "integrations")).toBe(false);
    expect(staff.some((l) => l.key === "email-automation")).toBe(false);
    expect(staff.some((l) => l.key === "reports")).toBe(false);
    expect(staff.some((l) => l.group === "Operations")).toBe(false);
    expect(staff.every((l) => Boolean(l.group))).toBe(true);
    expect(staff.some((l) => l.key === "team")).toBe(false);
    expect(staff.some((l) => l.key === "admin")).toBe(false);
    expect(staff.some((l) => l.key === "settings")).toBe(false);

    // Default without roleLabel (canManageTeam=false, canManageSetup=false) is counsellor profile.
    const legacyStaff = getAdmissionsNavLinks(false, false);
    expect(legacyStaff.some((l) => l.key === "imports")).toBe(false);
    expect(legacyStaff.some((l) => l.key === "integrations")).toBe(false);
    expect(legacyStaff.some((l) => l.key === "email-automation")).toBe(false);

    const admin = getAdmissionsNavLinks(true, true, "Admin");
    expect(admin.some((l) => l.key === "team")).toBe(true);
    expect(admin.some((l) => l.key === "settings")).toBe(true);
    expect(admin.some((l) => l.key === "admin")).toBe(true);
    expect(admin.some((l) => l.key === "integrations")).toBe(true);
    expect(admin.some((l) => l.key === "imports")).toBe(true);
    expect(admin.some((l) => l.key === "email-automation")).toBe(true);
    expect(admin.some((l) => l.key === "email-campaigns")).toBe(true);
    expect(admin.some((l) => l.key === "whatsapp-campaigns")).toBe(true);
    expect(admin.some((l) => l.key === "whatsapp-automation")).toBe(true);
    expect(admin.filter((l) => l.group === "Communications")).toHaveLength(4);
    expect(admin.some((l) => l.key === "documents-queue")).toBe(true);
    expect(admin.some((l) => l.key === "eligibility-queue")).toBe(true);
    expect(admin.some((l) => l.key === "assessment-queue")).toBe(true);
    expect(admin.find((l) => l.key === "documents-queue")?.group).toBe("Admissions Process");
    expect(admin.find((l) => l.key === "imports")?.group).toBe("Operations");
    expect(admin.find((l) => l.key === "reports")?.group).toBe("Operations");
    expect(admin.find((l) => l.key === "team")?.group).toBe("Management");

    expect(resolveSidebarLinks("Counsellor", "ADMISSIONS").some((l) => l.key === "team")).toBe(
      false,
    );
    expect(resolveSidebarLinks("Super Admin", "ADMISSIONS").some((l) => l.key === "admin")).toBe(
      true,
    );
    expect(
      resolveSidebarLinks("Admissions Manager", "ADMISSIONS").some((l) => l.key === "settings"),
    ).toBe(true);
    // Integrations / Automation pages authorize canManageLeadOps (Admin + Manager).
    expect(
      resolveSidebarLinks("Admissions Manager", "ADMISSIONS").some((l) => l.key === "integrations"),
    ).toBe(true);
    expect(
      resolveSidebarLinks("Admissions Manager", "ADMISSIONS").some((l) => l.key === "email-automation"),
    ).toBe(true);
  });

  it("shows Team / Admin hub only to roles the pages authorize (module / global admin)", () => {
    for (const label of ["Admissions Admin", "Admissions Manager", "Counsellor"]) {
      const links = resolveSidebarLinks(label, "ADMISSIONS");
      expect(links.some((l) => l.key === "team")).toBe(false);
      expect(links.some((l) => l.key === "admin")).toBe(false);
    }
    for (const label of ["Admin", "Global Super Admin", "Super Admin"]) {
      const links = resolveSidebarLinks(label, "ADMISSIONS");
      expect(links.some((l) => l.key === "team")).toBe(true);
      expect(links.some((l) => l.key === "admin")).toBe(true);
    }
    expect(getAdmissionsNavLinks(false, false, "Admin").some((l) => l.key === "team")).toBe(false);
  });

  it("restricts panel and reviewer navigation to relevant work", () => {
    expect(resolveAdmissionsNavProfile("Interview Panel Member")).toBe("panel");
    const panel = resolveSidebarLinks("Interview Panel Member", "ADMISSIONS");
    expect(panel.some((l) => l.key === "interviews")).toBe(true);
    expect(panel.some((l) => l.key === "leads")).toBe(false);
    expect(panel.some((l) => l.key === "integrations")).toBe(false);
    expect(panel.some((l) => l.key === "email-automation")).toBe(false);

    const reviewer = resolveSidebarLinks("Application Reviewer", "ADMISSIONS");
    expect(reviewer.some((l) => l.key === "applications")).toBe(true);
    expect(reviewer.some((l) => l.key === "leads")).toBe(false);
    expect(reviewer.some((l) => l.key === "integrations")).toBe(false);
  });

  it("keeps Global Super Admin on Admissions CRM nav inside the module", () => {
    const links = resolveSidebarLinks("Global Super Admin", "ADMISSIONS");
    expect(links.some((l) => l.key === "dashboard")).toBe(true);
    expect(links.some((l) => l.key === "leads")).toBe(true);
    expect(links.some((l) => l.href.startsWith("/super-admin"))).toBe(false);
  });

  it("syncs offer/interview detail breadcrumbs and confirmed pending handover sidebar", () => {
    const offerDetail = read("src/app/(protected)/admissions/offers/[offerId]/page.tsx");
    const interviewDetail = read(
      "src/app/(protected)/admissions/interviews/[interviewId]/page.tsx",
    );
    const confirmed = read("src/app/(protected)/admissions/confirmed/page.tsx");
    const automationNav = read("src/components/admissions/automation/automation-nav.tsx");
    expect(offerDetail).toContain("breadcrumbs={[");
    expect(offerDetail).toContain('{ label: "Offers", href: "/admissions/offers" }');
    expect(interviewDetail).toContain("breadcrumbs={[");
    expect(interviewDetail).toContain('{ label: "Interviews", href: "/admissions/interviews" }');
    expect(confirmed).toContain("ShellPageChrome");
    expect(confirmed).not.toContain("DashboardShell");
    expect(getAdmissionsNavLinks(false, false, "Counsellor").some((l) => l.key === "confirmed")).toBe(
      true,
    );
    expect(automationNav).toContain("var(--issm-primary)");
    expect(automationNav).toContain("var(--issm-surface-muted)");
  });

  it("supports responsive admissions shell chrome", () => {
    const shell = read("src/components/layout/issm-app-shell.tsx");
    const css = read("src/app/globals.css");
    expect(shell).toContain("issm-shell-admissions");
    expect(shell).toContain("issm-nav-toggle");
    expect(shell).toContain("issm-sidebar-collapse");
    expect(shell).toContain("issm-drawer-close");
    // Hydration-safe preference: start expanded, apply localStorage after mount
    // asynchronously (avoids react-hooks/set-state-in-effect + SSR mismatch).
    expect(shell).toContain("issm.admissions.sidebarCollapsed");
    expect(shell).toContain("useState(false)");
    expect(shell).toContain("setTimeout(applyPreference, 0)");
    expect(shell).toContain("effectiveCollapsed");
    expect(shell).not.toContain("sidebarReady");
    expect(shell).not.toContain("Close menu");
    expect(shell).not.toContain("Search coming soon");
    expect(shell).toContain("Breadcrumb");
    // Wave 0 responsive baseline: compact mobile search + truncated chrome text.
    expect(shell).toContain("issm-adm-search-toggle");
    expect(shell).toContain("Open search");
    expect(shell).toContain('block truncate text-[10px] text-[var(--issm-muted)]');
    expect(shell).toContain("issm-topbar-institution");
    expect(shell).toContain("flex-nowrap");
    expect(css).toContain(".issm-shell-admissions");
    expect(css).toContain("issm-nav-toggle");
    expect(css).toContain("min(300px, 82vw)");
    expect(css).toContain(".issm-topbar-institution");
    expect(css).toContain("issm-adm-sticky-actions");
    expect(css).toContain("--brand-primary");
    expect(css).toContain("#d91d52");
    expect(css).toContain("#18265b");
  });
});

describe("admissions UI foundation — premium Group A primitives", () => {
  it("defines admissions typography/spacing tokens without forking a second brand system", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("--issm-adm-title: 22px");
    expect(css).toContain("--issm-adm-section: 16px");
    expect(css).toContain("--issm-adm-body: 14px");
    expect(css).toContain("--issm-shadow-soft");
    expect(css).not.toContain(".issm-adm-skeleton");
    expect(css).toContain(".issm-adm-table-sticky");
    expect(css).toContain("--issm-brand: #d91d52");
    expect(css).toContain("issm-adm-kpi-grid");
  });

  it("strengthens PageHeader hierarchy and keeps compact option", () => {
    const header = read("src/components/admissions/ui/page-header.tsx");
    expect(header).toContain('size = "default"');
    expect(header).toContain("compact");
    expect(header).toContain("--issm-adm-title");
    expect(header).toContain("<h1");
    expect(header).toContain("breadcrumb");
    expect(header).toContain("status");
  });

  it("extends ErrorState with Retry and Drawer with sticky footer slot", () => {
    const empty = read("src/components/admissions/ui/empty-state.tsx");
    const drawer = read("src/components/admissions/ui/drawer.tsx");
    expect(empty).toContain("onRetry");
    expect(empty).toContain("retryLabel");
    expect(empty).toContain("action");
    expect(drawer).toContain("footer");
    expect(drawer).toContain("<footer");
  });

  it("exports skeleton primitives and uses them on Admissions loading routes", () => {
    const index = read("src/components/admissions/ui/index.ts");
    const loading = read("src/app/(protected)/admissions/loading.tsx");
    const dashboardLoading = read("src/app/(protected)/admissions/dashboard/loading.tsx");
    const skeleton = read("src/components/admissions/ui/skeleton.tsx");
    expect(index).toContain("AdmissionsPageSkeleton");
    expect(index).toContain("AdmissionsField");
    expect(index).toContain("ADMISSIONS_BUTTON_HIERARCHY");
    expect(skeleton).toContain("AdmissionsSkeletonTable");
    expect(skeleton).toContain("AdmissionsLoadingState");
    expect(loading).toContain("AdmissionsRoutePending");
    expect(loading).not.toContain("AdmissionsPageSkeleton");
    expect(loading).not.toContain("Loading Admissions…");
    expect(index).toContain("AdmissionsProgressLoader");
    expect(dashboardLoading).toContain("AdmissionsProgressLoader");
    expect(dashboardLoading).toContain('tone="brand"');
    expect(dashboardLoading).not.toContain("issm-adm-spinner");
    expect(dashboardLoading).not.toContain("AdmissionsSkeletonStatRow");
    expect(dashboardLoading).not.toContain("bg-zinc-200");
    expect(read("src/app/(protected)/admissions/imports/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/app/(protected)/admissions/imports/loading.tsx")).not.toContain(
      "AdmissionsLoadingState",
    );
    expect(read("src/components/admissions/ui/progress-loader.tsx")).toContain(
      "issm-adm-progress",
    );
    expect(read("src/components/admissions/ui/empty-state.tsx")).toContain("IssmLoader");
    expect(read("src/components/admissions/ui/empty-state.tsx")).toContain(
      'variant="section"',
    );
    expect(read("src/components/admissions/ui/empty-state.tsx")).toContain(
      "fullScreen",
    );
    expect(read("src/components/admissions/ui/skeleton.tsx")).toContain(
      "fullScreen",
    );
    expect(read("src/app/(protected)/admissions/duplicates/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/app/(protected)/admissions/email-center/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/components/auth/login-form.tsx")).toContain('module === "ADMISSIONS"');
    expect(read("src/components/auth/login-form.tsx")).toContain("Password is required.");
    expect(read("src/components/admissions/ui/empty-state.tsx")).not.toContain(
      "rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)]",
    );
  });

  it("refines DataTable hover/selected and defaults sticky bounded headers", () => {
    const table = read("src/components/admissions/ui/section-card.tsx");
    expect(table).toContain("stickyHeader = true");
    expect(table).toContain("issm-adm-table-sticky");
    expect(table).toContain("overflow-y-auto");
    expect(table).toContain("aria-selected");
    expect(table).toContain("data-selected");
    expect(table).toContain("hover]:bg-[var(--issm-brand-soft)]/40");
  });

  it("documents button hierarchy and adds destructive variant additively", () => {
    const hierarchy = read("src/components/admissions/ui/button-hierarchy.ts");
    const button = read("src/components/ui/button.tsx");
    expect(hierarchy).toContain("primary");
    expect(hierarchy).toContain('destructive: "destructive"');
    expect(hierarchy).toContain('secondary: "navy"');
    expect(button).toContain("destructive:");
    expect(button).toContain("navy:");
  });

  it("keeps modal focus stable while typing in Application Forms question editor", () => {
    const modal = read("src/components/admissions/ui/modal.tsx");
    const editor = read("src/components/admissions/application-form-editor.tsx");
    expect(modal).toContain("onCloseRef");
    expect(modal).toContain("// Only re-bind when open toggles");
    expect(modal).toContain('input:not([disabled]):not([type="hidden"])');
    expect(editor).toContain("editDraft");
    expect(editor).toContain("openQuestionEditor");
    expect(editor).toContain("commitQuestionEditor");
    expect(editor).toContain("Apply");
    expect(editor).toContain("Cancel");
  });

  it("exports shared Process desk chrome and queue route loaders", () => {
    const index = read("src/components/admissions/ui/index.ts");
    const chrome = read("src/components/admissions/ui/process-desk-chrome.tsx");
    expect(index).toContain("AdmissionsProcessDeskChrome");
    expect(chrome).toContain("AdmissionsBackButton");
    expect(read("src/app/(protected)/admissions/fees/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/app/(protected)/admissions/selected/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/app/(protected)/admissions/queues/documents/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/components/admissions/operational-queue-workspace.tsx")).toContain(
      "IssmDataTable",
    );
    expect(read("src/components/admissions/operational-queue-workspace.tsx")).toContain(
      "AdmissionsProcessDeskChrome",
    );
  });
});

describe("admissions UI foundation — command center", () => {
  it("loads real command center metrics on the dashboard via the shared reporting service", () => {
    const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");
    const commandCenter = read("src/components/admissions/command-center.tsx");
    const service = read("src/server/services/admissions/command-center.ts");
    const population = read("src/server/services/admissions/command-center-population.ts");
    const reportingService = read("src/server/services/admissions/reporting/index.ts");
    expect(dashboard).toContain("DashboardMetricsPanel");
    expect(population).toContain("getAdmissionsCommandCenterMetrics");
    expect(population).toContain("getCommandCenterPrimaryMetrics");
    expect(commandCenter).toContain("visibleCommandCenterFunnelStages");
    expect(dashboard).toContain("DashboardMetricsPanel");
    expect(commandCenter).toContain("Admissions Command Center");
    expect(commandCenter).toContain("Five-round admissions funnel");
    expect(commandCenter).toContain("Today's priorities");
    expect(commandCenter).toContain("Today's Action Center");
    expect(commandCenter).toContain("Lead Source Performance");
    expect(commandCenter).toContain("businessJourney");
    expect(commandCenter).toContain("applicationsHrefForBusinessRound");
    expect(commandCenter).toContain("Team performance");
    expect(commandCenter).toContain("Admissions objectives");
    expect(commandCenter).toContain("Lead source performance");
    expect(commandCenter).not.toContain("Programme Performance");
    expect(commandCenter).not.toContain("Application Age");
    expect(commandCenter).not.toContain("Process Queue");
    expect(commandCenter).toContain("Open My Work");
    expect(commandCenter).toContain("performance.topSources");
    expect(commandCenter).toContain("performance.topCounsellors");
    expect(commandCenter).toContain("intelligence");
    expect(reportingService).toContain("loadDashboardPrimaryIntelligence");
    expect(reportingService).not.toContain("loadDashboardSecondaryIntelligence");
    expect(reportingService).toContain("deleted_at");
    expect(commandCenter).toContain('"/admissions/queues/documents"');
    expect(commandCenter).toContain('"/admissions/queues/eligibility"');
    expect(commandCenter).not.toContain("AdmissionsBackButton");
    expect(commandCenter).not.toContain("CommandCenterFiltersPanel");
    // command-center.ts is a thin adapter over the reporting service now —
    // real queries live in reporting/index.ts, shared with the Reports workspace.
    expect(service).toContain("getDashboardAnalytics");
    expect(reportingService).toContain("admission_leads");
    expect(reportingService).toContain("admission_confirmations");
    expect(service).not.toMatch(/localStorage|fake|mock data/i);
    expect(reportingService).not.toMatch(/localStorage|fake|mock data/i);
  });

  it("keeps Group B dashboard hierarchy frontend-only with role-aware emphasis", () => {
    const commandCenter = read("src/components/admissions/command-center.tsx");
    expect(commandCenter).toContain("primaryCta");
    expect(commandCenter).toContain("attentionItems");
    expect(commandCenter).toContain("primaryKpis");
    expect(commandCenter).toContain("isCounsellor");
    expect(commandCenter).toContain("isReviewer");
    expect(commandCenter).toContain("isPanel");
    expect(commandCenter).toContain("AnalyticsCard");
    expect(commandCenter).toContain("BarChart");
    expect(commandCenter).toContain("AdmissionsErrorState");
    expect(commandCenter).toContain("AdmissionsStatCard");
    expect(commandCenter).toContain("AdmissionsKpiGrid");
    expect(commandCenter).toContain("Retry");
    expect(commandCenter).not.toContain("from \"@/components/ui/card\"");
    expect(commandCenter).toContain("programmeId");
    expect(commandCenter).toContain("linkTo(primaryCta.href)");
  });

  it("exposes frontend-only status labels without changing backend enums", () => {
    const labels = read("src/lib/admissions/status-labels.ts");
    expect(labels).toContain('NEW: "New"');
    expect(labels).toContain('FOLLOW_UP: "Follow-up"');
    expect(labels).toContain('NOT_INTERESTED: "Not Interested"');
    expect(labels).toContain('SUBMITTED: "Submitted"');
    expect(labels).toContain('PENDING: "Pending"');
    expect(labels).toContain('HOLD: "Hold"');
    expect(labels).toContain("Rejected — resubmission required");
    expect(labels).not.toContain("DISQUALIFIED");
    expect(labels).not.toContain('DEFERRED: "Deferred"');
    expect(labels).toContain("labelAdmissionStatus");
    expect(labels).toContain("Does NOT change database values");
    // Application map must not invent UNDER_REVIEW as an application status.
    expect(labels).toMatch(/const APPLICATION_STATUS_LABELS[\s\S]*?CANCELLED: "Cancelled"/);
    expect(labels).not.toMatch(
      /const APPLICATION_STATUS_LABELS[\s\S]*?UNDER_REVIEW[\s\S]*?const OFFER_STATUS_LABELS/,
    );
  });
});

describe("admissions UI foundation — lists and detail", () => {
  it("renders lead table with schema-backed columns and filters", () => {
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    const deskTable = read("src/components/admissions/lead-desk-data-table.tsx");
    const historyPanel = read("src/components/admissions/lead-reassignment-history-panel.tsx");
    expect(workspace).toContain("LeadDeskDataTable");
    expect(workspace).toContain("LeadReassignmentHistoryPanel");
    expect(historyPanel).toContain("AdmissionsDataTable");
    expect(deskTable).toContain("IssmDataTable");
    expect(deskTable).toContain("AdmissionsStatusBadge");
    expect(deskTable).toContain('label: "Lead"');
    expect(deskTable).toContain('label: "Assigned"');
    expect(deskTable).toContain('label: "Next Follow-up"');
    expect(deskTable).toContain('label: "Programme"');
    expect(deskTable).toContain('label: "Source"');
    expect(deskTable).not.toMatch(/\bPriority\b/);
    expect(deskTable).not.toMatch(/Last Contact/);
  });

  it("polishes lead detail with a real merged timeline (no CRM phase placeholder)", () => {
    const detail = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(detail).toContain("Activity timeline");
    expect(detail).not.toContain("Coming in CRM Operations Phase");
    expect(detail).toContain("SourceIntelligenceCard");
    expect(detail).toContain("buildSourceIntelligenceView");
    expect(detail).toContain("Record Call Outcome");
    expect(detail).toContain("#lead-followups");
    expect(detail).toContain("#lead-calls");
    expect(detail).toContain("#lead-convert");
    expect(detail).toContain("Convert to application");
  });


  it("renders interview, offer, and confirmed tables", () => {
    const interviews = read("src/components/admissions/interviews-workspace.tsx");
    const offers = read("src/components/admissions/offers-workspace.tsx");
    const confirmed = read("src/components/admissions/confirmed-admissions-workspace.tsx");
    expect(interviews).toContain("IssmDataTable");
    expect(interviews).toContain("interviewer_names");
    expect(interviews).toContain("Interviewer");
    expect(offers).toContain("IssmDataTable");
    expect(offers).toContain("offer_number");
    expect(confirmed).toContain("IssmDataTable");
    expect(confirmed).toContain("handover_status");
  });

  it("builds application lifecycle stages from real panel state", () => {
    const application = {
      id: "a1",
      institution_id: "i1",
      applicant_id: "p1",
      admission_program_offering_id: "o1",
      application_number: "APP-1",
      status: "SUBMITTED",
      submitted_at: "2026-01-01T00:00:00.000Z",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      created_by: null,
      updated_by: null,
      applicant_first_name: "Ada",
      applicant_middle_name: null,
      applicant_last_name: "Lovelace",
      applicant_email: "ada@example.com",
      applicant_mobile: "9999999999",
      applicant_alternate_mobile: null,
      applicant_date_of_birth: null,
      programme_id: "pr1",
      programme_code: "MBA",
      programme_name: "MBA",
      intake_id: "in1",
      intake_name: "Fall",
      cycle_id: "c1",
      cycle_name: "2026",
      offering_status: "OPEN",
    } as AdmissionApplicationDetail;

    const documentCompleteness: AdmissionDocumentCompleteness = {
      requiredTotal: 2,
      requiredVerified: 2,
      requiredMissing: 0,
      requiredRejected: 0,
      requiredUnderReview: 0,
      state: "COMPLETE",
      summary: "2 / 2 required verified",
    };

    const eligibilityDetail = {
      review: { status: "ELIGIBLE" },
      rules: [],
      results: [],
      events: [],
      documentCompleteness,
    } as unknown as AdmissionEligibilityReviewDetail;

    const assessmentPanel = {
      mappings: [],
      attempts: [],
      eligibilityStatus: "ELIGIBLE",
      canSchedule: false,
    } as AdmissionApplicationAssessmentPanel;

    const interviewPanel = {
      rounds: [],
      interviews: [],
      eligibilityStatus: "ELIGIBLE",
      assessmentReady: true,
      canSchedule: false,
    } as AdmissionApplicationInterviewPanel;

    const selectionPanel = {
      readiness: {
        applicationReady: true,
        documentsReady: true,
        eligibilityReady: true,
        assessmentReady: true,
        interviewReady: true,
        ready: true,
        applicationStatus: "SUBMITTED",
        documentsSummary: "",
        eligibilityStatus: "ELIGIBLE",
        eligibilityCondition: null,
        assessmentSummary: "",
        interviewSummary: "",
        interviewRecommendation: null,
        blockers: [],
      },
      decision: { decision: "SELECTED" },
      events: [],
      interviewRecommendation: null,
    } as unknown as AdmissionApplicationSelectionPanel;

    const offerPanel = {
      offers: [{ status: "ACCEPTED", offer_number: "OFF-1" }],
      confirmation: {
        selectionSelected: true,
        hasActiveOrAcceptedOffer: true,
        offerAccepted: true,
        ready: true,
      },
      selectionDecision: "SELECTED",
    } as unknown as AdmissionApplicationOfferPanel;

    const confirmationPanel = {
      readiness: {},
      confirmation: { status: "CONFIRMED", admission_number: "ADM-1" },
      events: [],
      canConfirm: false,
    } as unknown as AdmissionApplicationConfirmationPanel;

    const handoverPanel = {
      readiness: {},
      handover: { status: "COMPLETED" },
      events: [],
      canExecute: false,
    } as unknown as AdmissionApplicationHandoverPanel;

    const stages = deriveApplicationLifecycleStages({
      application,
      documentCompleteness,
      eligibilityDetail,
      assessmentPanel,
      interviewPanel,
      selectionPanel,
      offerPanel,
      confirmationPanel,
      handoverPanel,
    });

    expect(stages.map((s) => s.id)).toEqual([
      "application",
      "documents",
      "eligibility",
      "assessment",
      "interview",
      "selection",
      "offer",
      "confirmation",
      "handover",
    ]);
    expect(stages.find((s) => s.id === "application")?.state).toBe("completed");
    expect(stages.find((s) => s.id === "documents")?.state).toBe("completed");
    expect(stages.find((s) => s.id === "selection")?.state).toBe("completed");
    expect(stages.find((s) => s.id === "handover")?.state).toBe("completed");
    expect(stages.find((s) => s.id === "assessment")?.state).toBe("not_required");
  });

  it("wires application detail with progress foundation and URL-synced tabs", () => {
    const detail = read("src/components/admissions/application-detail.tsx");
    const tabs = read("src/components/admissions/ui/tabs.tsx");
    const progress = read("src/components/admissions/ui/application-progress.tsx");
    expect(detail).toContain("AdmissionsApplicationProgress");
    expect(detail).toContain("interactive");
    expect(detail).toContain("deriveBusinessJourney");
    expect(detail).toContain("businessJourneySnapshotFromPanels");
    expect(detail).toContain("Blockers");
    expect(detail).toContain("Current stage");
    expect(detail).toContain('id: "history"');
    expect(detail).toContain("ApplicationDocumentsPanel");
    expect(detail).toContain("syncToUrl");
    expect(progress).toContain("AdmissionsLifecycleStepper");
    expect(progress).toContain("interactive");
    expect(progress).toContain("window.location.search");
    expect(progress).toContain('params.set("tab", tabId)');
    expect(tabs).toContain("syncToUrl");
    expect(tabs).toContain("paramName");
  });
});
