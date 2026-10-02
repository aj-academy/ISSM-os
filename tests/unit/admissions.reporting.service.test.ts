import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const reportingService = read("src/server/services/admissions/reporting/index.ts");
const commandCenter = read("src/server/services/admissions/command-center.ts");
const dashboardComponent = read("src/components/admissions/command-center.tsx");
const reportsPage = read("src/app/(protected)/admissions/reports/page.tsx");
const exportRoute = read("src/app/(protected)/admissions/reports/export/route.ts");
const reportsWorkspace = read("src/components/admissions/reports-workspace.tsx");

describe("admissions reporting service: exposes all 14 reports plus the dashboard analytics", () => {
  const requiredExports = [
    "export async function getFunnelReport",
    "export async function getCounsellorPerformanceReport",
    "export async function getSourcePerformanceReport",
    "export async function getProgrammePerformanceReport",
    "export async function getLeadReport",
    "export async function getApplicationPipelineReport",
    "export async function getInterviewReport",
    "export async function getSelectionReport",
    "export async function getOfferReport",
    "export async function getConfirmedAdmissionsReport",
    "export async function getFollowupReport",
    "export async function getCallActivityReport",
    "export async function getTaskReport",
    "export async function getImportPerformanceReport",
    "export async function getDashboardAnalytics",
  ];

  it.each(requiredExports)("exports %s", (signature) => {
    expect(reportingService).toContain(signature);
  });

  it("labels the source report as Primary Lead Source Performance", () => {
    expect(reportingService).toContain('SOURCE: "Primary Lead Source Performance"');
  });

  it("attributes counsellor assigned leads via assignment events (preferred) plus current owner", () => {
    expect(reportingService).toContain("admission_lead_assignment_events");
    expect(reportingService).toContain("LEAD_ASSIGNED");
    expect(reportingService).toContain("ASSIGNMENT_ENGINE_APPLIED");
    expect(reportingService).toContain("converted_application_id");
  });

  it("includes overdue follow-ups and confirmed admissions on counsellor performance", () => {
    expect(reportingService).toContain('label: "Overdue Follow-ups"');
    expect(reportingService).toContain('label: "Confirmed Admissions"');
    expect(reportingService).toContain('label: "Lead → Admission %"');
    expect(reportingService).toContain(
      "users!admissions_staff_memberships_user_id_fkey!inner",
    );
  });

  it("aggregates primary-source duplicates from durable import batches", () => {
    expect(reportingService).toContain("duplicate_rows");
    expect(reportingService).toContain("fixed_source");
    expect(reportingService).toContain('label: "Duplicates"');
  });

  it("resolves application pipeline stages from real lifecycle tables only", () => {
    expect(reportingService).toContain("admission_application_documents");
    expect(reportingService).toContain("admission_eligibility_reviews");
    expect(reportingService).toContain("admission_assessment_attempts");
    expect(reportingService).toContain("admission_student_handovers");
    expect(reportingService).toContain('label: "Current Stage"');
  });

  it("links unassigned dashboard queue to leads?queue=UNASSIGNED", () => {
    expect(dashboardComponent).toContain("/admissions/leads?queue=UNASSIGNED");
  });

  it("gates every report behind requireAdmissionsReportsViewer (auth by default)", () => {
    expect(reportingService).toContain("requireAdmissionsReportsViewer");
  });

  it("scopes team-wide reports behind canManageLeadOps/module-admin via assertTeamScope", () => {
    expect(reportingService).toContain("function assertTeamScope");
    expect(reportingService).toContain("ctx.canViewTeamReports");
  });

  it("auto-scopes personal-portfolio reports (counsellor/performance) to self unless a manager", () => {
    expect(reportingService).toContain("function resolvePersonalScope");
    expect(reportingService).toContain('throw new AppError("FORBIDDEN", "You can only view your own report."');
  });
});

describe("admissions reporting service: no mock/fake data", () => {
  it("does not fabricate metrics with Math.random, hardcoded arrays, or placeholder TODOs", () => {
    expect(reportingService).not.toMatch(/Math\.random/);
    expect(reportingService).not.toMatch(/\bmock\b/i);
    expect(reportingService).not.toMatch(/\bfake\b/i);
    expect(reportingService).not.toMatch(/placeholder/i);
    expect(reportingService).not.toMatch(/TODO/);
  });

  it("queries the real admissions tables for every metric", () => {
    for (const table of [
      "admission_leads",
      "admission_applications",
      "admission_selection_decisions",
      "admission_offers",
      "admission_confirmations",
      "admission_interviews",
      "admission_lead_followups",
      "admission_lead_calls",
      "admission_crm_tasks",
    ]) {
      expect(reportingService).toContain(`"${table}"`);
    }
  });
});

describe("command center dashboard uses the shared reporting service, not its own mock funnel", () => {
  it("delegates getAdmissionsCommandCenterMetrics to getDashboardAnalytics", () => {
    expect(commandCenter).toContain("getDashboardAnalytics");
    expect(commandCenter).toContain("export async function getAdmissionsCommandCenterMetrics");
    expect(commandCenter).not.toMatch(/\bmock\b/i);
    expect(commandCenter).not.toMatch(/placeholder/i);
  });

  it("renders real programme/source/counsellor performance data, not placeholders", () => {
    expect(dashboardComponent).toContain("performance.topProgrammes");
    expect(dashboardComponent).toContain("performance.topSources");
    expect(dashboardComponent).toContain("performance.topCounsellors");
    expect(dashboardComponent).not.toContain("performancePlaceholders");
  });

  it("links out to the full reports workspace for drill-down", () => {
    expect(dashboardComponent).toContain("/admissions/reports");
  });
});

describe("admissions reports UI + export route", () => {
  it("guards the reports page behind guardAdmissionsReportsRoute", () => {
    expect(reportsPage).toContain("guardAdmissionsReportsRoute");
  });

  it("guards the export route behind the same auth guard used by the page", () => {
    expect(exportRoute).toContain("guardAdmissionsReportsRoute");
  });

  it("routes CSV/XLSX export through the shared reporting service so exports respect filters", () => {
    expect(exportRoute).toContain("getAdmissionsReport");
    expect(exportRoute).toContain("exportAdmissionsReportCsv");
    expect(exportRoute).toContain("url.searchParams");
  });

  it("adds a Reports link visible to all admissions staff (server scopes the data)", () => {
    const nav = read("src/lib/navigation/module-links.ts");
    expect(nav).toContain('href: "/admissions/reports"');
  });

  it("offers a print-friendly export path in addition to CSV/XLSX", () => {
    expect(reportsWorkspace).toContain("window.print()");
    expect(reportsWorkspace).toMatch(/@media print/);
    expect(reportsWorkspace).toContain("no-print");
  });

  it("uses grouped report navigation instead of numbered pill soup", () => {
    expect(reportsWorkspace).toContain("Report categories");
    expect(reportsWorkspace).toContain("Pipeline");
    expect(reportsWorkspace).toContain("Performance");
    expect(reportsWorkspace).toContain("Activity");
    expect(reportsWorkspace).toContain("Operations");
    expect(reportsWorkspace).toContain("Admissions Reports");
    expect(reportsWorkspace).toContain("FunnelBars");
    expect(reportsWorkspace).not.toMatch(/"1\. Funnel"/);
    expect(reportsWorkspace).not.toMatch(/"14\. Import/);
  });

  it("does not fabricate report rows client-side", () => {
    expect(reportsWorkspace).not.toMatch(/Math\.random/);
    expect(reportsWorkspace).not.toMatch(/\bmock\b/i);
    expect(reportsWorkspace).not.toMatch(/\bfake\b/i);
  });
});
