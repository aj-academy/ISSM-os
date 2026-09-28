import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canManageAdmissionsLeadOps,
  canViewAdmissionsReports,
  canViewAdmissionsTeamReports,
} from "@/lib/admissions/access";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const access = read("src/lib/admissions/access.ts");
const authz = read("src/server/authz/admissions.ts");
const reportingService = read("src/server/services/admissions/reporting/index.ts");

describe("canViewAdmissionsReports: any active admissions staff member", () => {
  it("allows any staff member with the Admissions module, regardless of role", () => {
    expect(canViewAdmissionsReports(true)).toBe(true);
  });

  it("denies a user without the Admissions module at all", () => {
    expect(canViewAdmissionsReports(false)).toBe(false);
  });
});

describe("canViewAdmissionsTeamReports: lead-ops manager or module admin only", () => {
  it("denies a plain COUNSELLOR team-wide reports", () => {
    expect(canViewAdmissionsTeamReports([], true, [], "ADMISSIONS_COUNSELLOR")).toBe(false);
  });

  it("denies an interview PANEL_MEMBER team-wide reports", () => {
    expect(canViewAdmissionsTeamReports([], true, [], "PANEL_MEMBER")).toBe(false);
  });

  it("allows an ADMISSIONS_MANAGER team-wide reports", () => {
    expect(canViewAdmissionsTeamReports([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
  });

  it("allows an ADMISSIONS_ADMIN team-wide reports", () => {
    expect(canViewAdmissionsTeamReports([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
  });

  it("matches canManageAdmissionsLeadOps exactly (single source of truth, no drift)", () => {
    const cases: Array<[string | null]> = [
      ["ADMISSIONS_COUNSELLOR"],
      ["ADMISSIONS_MANAGER"],
      ["ADMISSIONS_ADMIN"],
      ["PANEL_MEMBER"],
      [null],
    ];
    for (const [staffRole] of cases) {
      expect(canViewAdmissionsTeamReports([], true, [], staffRole)).toBe(
        canManageAdmissionsLeadOps([], true, [], staffRole),
      );
    }
  });
});

describe("reporting service: personal-portfolio scope is enforced, not advisory", () => {
  it("resolvePersonalScope throws FORBIDDEN when a non-manager requests someone else's data", () => {
    expect(reportingService).toContain(
      'throw new AppError("FORBIDDEN", "You can only view your own report."',
    );
  });

  it("resolvePersonalScope forces self-scope for a non-manager even without an explicit request", () => {
    expect(reportingService).toContain("return ctx.session.user.id;");
  });

  it("personal-portfolio reports (counsellor/lead/follow-up/call/task) all call resolvePersonalScope", () => {
    for (const marker of [
      "export async function getCounsellorPerformanceReport",
      "export async function getLeadReport",
      "export async function getFollowupReport",
      "export async function getCallActivityReport",
      "export async function getTaskReport",
    ]) {
      const idx = reportingService.indexOf(marker);
      expect(idx).toBeGreaterThan(-1);
      const nextFnIdx = reportingService.indexOf("\nexport async function", idx + marker.length);
      const body = reportingService.slice(idx, nextFnIdx === -1 ? undefined : nextFnIdx);
      expect(body).toContain("resolvePersonalScope");
    }
  });

  it("team-only reports (application/interview/selection/offer/confirmed/import) all call assertTeamScope", () => {
    for (const marker of [
      "export async function getApplicationPipelineReport",
      "export async function getInterviewReport",
      "export async function getSelectionReport",
      "export async function getOfferReport",
      "export async function getConfirmedAdmissionsReport",
      "export async function getImportPerformanceReport",
    ]) {
      const idx = reportingService.indexOf(marker);
      expect(idx).toBeGreaterThan(-1);
      const nextFnIdx = reportingService.indexOf("\nexport async function", idx + marker.length);
      const body = reportingService.slice(idx, nextFnIdx === -1 ? undefined : nextFnIdx);
      expect(body).toContain("assertTeamScope(ctx)");
    }
  });
});

describe("Reports route guard mirrors requireAdmissionsUser + assertCanViewAdmissionsReports", () => {
  it("guardAdmissionsReportsRoute delegates to requireAdmissionsReportsViewer", () => {
    expect(authz).toContain("export async function guardAdmissionsReportsRoute");
    expect(authz).toContain("requireAdmissionsReportsViewer();");
  });

  it("requireAdmissionsReportsViewer asserts canViewReports before returning context", () => {
    expect(authz).toContain("assertCanViewAdmissionsReports(ctx.canViewReports);");
  });

  it("canViewAdmissionsReports/canViewAdmissionsTeamReports live in the pure access module", () => {
    expect(access).toContain("export function canViewAdmissionsReports");
    expect(access).toContain("export function canViewAdmissionsTeamReports");
  });
});
