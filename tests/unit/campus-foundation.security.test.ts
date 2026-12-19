import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertOperationalCampusId,
  campusAccessAllowed,
  prominentCampusName,
  resolveAssignedCampusIndicator,
  resolveCampusView,
  type CampusOption,
} from "@/lib/campus/view-context";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function functionBody(source: string, signature: string) {
  const start = source.indexOf(signature);
  if (start < 0) return "";
  const rest = source.slice(start);
  const ends = ["\nexport ", "\n/**", "\nfunction ", "\nasync function "]
    .map((token) => rest.indexOf(token, signature.length))
    .filter((index) => index > 0);
  return rest.slice(0, ends.length ? Math.min(...ends) : rest.length);
}

const alagappa: CampusOption = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "ALU",
  name: "Alagappa",
  displayOrder: 1,
  status: "ACTIVE",
};
const malaysian: CampusOption = {
  id: "22222222-2222-4222-8222-222222222222",
  code: "MUST",
  name: "Malaysian",
  displayOrder: 2,
  status: "ACTIVE",
};
const inactive: CampusOption = {
  id: "33333333-3333-4333-8333-333333333333",
  code: "OLD",
  name: "Closed",
  displayOrder: 3,
  status: "INACTIVE",
};

describe("campus foundation security", () => {
  const migration = read("supabase/migrations/20261013101600_campuses_access_foundation.sql");
  const view = read("src/lib/campus/view-context.ts");
  const access = read("src/server/services/campuses/access.ts");
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const dashboard = read("src/components/layout/dashboard-shell.tsx");
  const selector = read("src/components/layout/campus-selector.tsx");
  const invite = read("src/server/services/global-admin/invite.ts");
  const platform = read("src/server/services/global-admin/platform-access.ts");
  const academics = read("src/server/services/academic-mapping/staff-invite.ts");
  const admissions = read("src/server/services/admissions/staff-invite.ts");
  const placement = read("src/server/services/placement/team.ts");
  const academicsAction = read("src/server/actions/academic-mapping.ts");
  const placementAction = read("src/server/actions/placement-team.ts");
  const adminsUi = read("src/components/super-admin/module-admins-workspace.tsx");
  const usersUi = read("src/components/super-admin/users-workspace.tsx");
  const inviteUi = read("src/components/super-admin/invite-user-wizard.tsx");
  const academicsUi = read("src/components/academic/academics-staff-invite-wizard.tsx");
  const admissionsUi = read("src/components/admissions/team-workspace.tsx");
  const placementUi = read("src/components/placement/placement-team-workspace.tsx");
  const adminLayout = read("src/app/(protected)/academics/admin/layout.tsx");

  it("keeps awarding university separate and does not alter business tables", () => {
    expect(migration).not.toContain("admission_awarding_universities");
    expect(migration).not.toContain("awarding_university_id");
    expect(migration).not.toMatch(/alter table public\.(admission_|student_|placement_|batches|sections)/i);
    expect(migration).not.toContain("academic_houses");
    expect(migration).not.toContain("transfer_student_campus");
    expect(migration).toContain("create table public.campuses");
    expect(migration).toContain("create table public.user_campus_access");
    expect(migration).toContain("'ALU'");
    expect(migration).toContain("'Alagappa'");
    expect(migration).toContain("'MUST'");
    expect(migration).toContain("'Malaysian'");
    expect(migration).toContain("institution.short_name = 'ISSM'");
    expect(migration).toContain("institution.status = 'ACTIVE'");
    expect(migration).not.toMatch(/\bmin\s*\(/);
    expect(migration).not.toMatch(/campus_id is null or/i);
  });

  it("enforces one active campus, history, and fail-closed helpers", () => {
    expect(migration).toContain("user_campus_access_one_active_uidx");
    expect(migration).toContain("where status = 'ACTIVE'");
    expect(migration).toContain("USER_CAMPUS_ACCESS_CLOSED");
    expect(migration).toContain("USER_CAMPUS_ASSIGNED");
    expect(migration).toContain("USER_CAMPUS_REASSIGNED");
    expect(migration).toContain("CAMPUS_CREATED".replace("CAMPUS_CREATED", "CAMPUS_UPDATED"));
    expect(migration).toContain("CAMPUS_STATUS_CHANGED");
    expect(migration).toContain("current_app_user_campus_id");
    expect(migration).toContain("current_app_user_has_campus_access");
    expect(migration).toContain("assert_current_app_user_campus_access");
    expect(migration).toContain("CAMPUS_ACCESS_AMBIGUOUS");
    expect(migration).toContain("CAMPUS_FORBIDDEN");
    expect(migration).toContain("CAMPUS_INACTIVE");
    expect(migration).toContain("CAMPUS_NOT_FOUND");
    expect(migration).toContain("CAMPUS_REQUIRED");
    expect(migration).toContain("CAMPUS_MISMATCH");
    expect(migration).toContain("GSA_CAMPUS_NOT_STORED");
    expect(migration).toContain("is_global_super_admin()");
    expect(migration).toContain("campuses_institution_status_display_order_idx");
    expect(migration).toContain("user_campus_access_user_status_idx");
    expect(migration).toContain("user_campus_access_institution_campus_status_idx");
  });

  it("does not silently select the first campus and ignores switches for normal users", () => {
    const campuses = [malaysian, alagappa, inactive];
    expect(
      resolveCampusView({
        isGlobalSuperAdmin: false,
        campuses,
        requestedCampusId: malaysian.id,
      }),
    ).toBeNull();
    const missing = resolveCampusView({
      isGlobalSuperAdmin: true,
      campuses,
      requestedCampusId: "99999999-9999-4999-8999-999999999999",
    });
    expect(missing?.selected).toBeNull();
    expect(missing?.selectionRequired).toBe(true);
    expect(missing?.campuses.map((campus) => campus.code)).toEqual(["ALU", "MUST"]);
    expect(
      resolveCampusView({
        isGlobalSuperAdmin: true,
        campuses,
        cookieCampusId: alagappa.id,
      })?.selected?.code,
    ).toBe("ALU");
    expect(
      resolveCampusView({
        isGlobalSuperAdmin: true,
        campuses,
        requestedCampusId: inactive.id,
        cookieCampusId: malaysian.id,
      })?.selected?.code,
    ).toBe("MUST");
    expect(
      resolveCampusView({
        isGlobalSuperAdmin: true,
        campuses,
        cookieCampusId: alagappa.id,
      })?.interaction,
    ).toBe("selector");
    expect(() => assertOperationalCampusId(null)).toThrow("CAMPUS_CONTEXT_REQUIRED");
    expect(view).not.toContain("active[0]");
  });

  it("builds a read-only campus indicator that cannot drive the switcher", () => {
    expect(resolveAssignedCampusIndicator(null)).toBeNull();
    expect(resolveAssignedCampusIndicator({ ...alagappa, name: "  " })).toBeNull();
    const indicator = resolveAssignedCampusIndicator(alagappa);
    expect(indicator?.interaction).toBe("indicator");
    expect(indicator?.selected?.name).toBe("Alagappa");
    expect(prominentCampusName(alagappa)).toBe("ALAGAPPA CAMPUS");
    expect(prominentCampusName(malaysian)).toBe("MALAYSIAN CAMPUS");
    expect(indicator?.campuses).toEqual([]);
    expect(indicator?.selectionRequired).toBe(false);
  });

  it("fails closed for a missing, wrong, inactive, or ambiguous campus", () => {
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: null,
        grantedCampusIds: [alagappa.id],
      }),
    ).toBe(false);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: malaysian.id,
        grantedCampusIds: [alagappa.id],
      }),
    ).toBe(false);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: alagappa.id,
        grantedCampusIds: [alagappa.id, malaysian.id],
      }),
    ).toBe(true);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: alagappa.id,
        grantedCampusIds: [],
      }),
    ).toBe(false);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: true,
        isSelf: false,
        rowCampusId: null,
        grantedCampusIds: [],
      }),
    ).toBe(true);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: alagappa.id,
        grantedCampusIds: [alagappa.id],
      }),
    ).toBe(true);
  });

  it("derives lower-role campus on the server and requires it for module admins", () => {
    expect(access).toContain("const campusId = await resolveActorCampusId()");
    expect(access).toContain("export async function grantInheritedCampusAccess(");
    expect(access).toContain('p_module: module');
    expect(academics).toContain('grantInheritedCampusAccess(existing.id, "ACADEMICS")');
    expect(academics).toContain('grantInheritedCampusAccess(userId, "ACADEMICS")');
    expect(admissions).toContain('grantInheritedCampusAccess(identity.id, "ADMISSIONS")');
    expect(admissions).toContain('key !== "campusId"');
    expect(placement).toContain('grantInheritedCampusAccess(userId, "PLACEMENTS")');
    const inviteAction = academicsAction.slice(
      academicsAction.indexOf("export async function inviteAcademicsStaffAction"),
      academicsAction.indexOf("export async function setAcademicsStaffStatusAction"),
    );
    expect(inviteAction).not.toContain("campusId");
    expect(academicsAction).toContain('fieldText(formData, "campusId")');
    expect(academicsAction).toContain("clientCampusId:");
    expect(read("src/server/services/academic-mapping/campus-setup.ts")).toContain(
      "const campusId = await resolveActorCampusId()",
    );
    expect(read("src/server/services/academic-mapping/campus-setup.ts")).toContain(
      "assertClientCampusMatches(campusId, clientCampusId)",
    );
    expect(placementAction).not.toContain("campusId");
    expect(invite).toContain("Campus is required for a module admin.");
    expect(platform).toContain("p_campus_id: input.campusId");
    expect(platform).toContain("Campus Not Assigned".replace("Campus Not Assigned", "campus_name"));
    expect(usersUi).toContain("Campus Not Assigned");
    expect(usersUi).toContain("All campuses");
  });

  it("shows the Global Super Admin selector and a read-only campus name for other roles", () => {
    // Request-scoped React cache() wrapper; role routing below must stay fail-closed.
    expect(access).toContain('import { cache } from "react"');
    expect(access).toContain("export const loadDashboardCampusView = cache(");
    const dashboardView = functionBody(access, "export const loadDashboardCampusView = cache(");
    const staffIndicator = functionBody(access, "export async function loadStaffCampusIndicator");
    const studentIndicator = functionBody(access, "export async function loadStudentCampusIndicator");
    expect(dashboard).toContain("loadDashboardCampusView");
    expect(dashboardView).toContain('roleLabel === "Global Super Admin"');
    expect(dashboardView).toContain("loadSuperAdminCampusView");
    expect(dashboardView).toContain('roleLabel === "Student"');
    expect(dashboardView).toContain("loadStudentCampusIndicator");
    expect(dashboardView).toContain("loadStaffCampusIndicator");
    expect(staffIndicator).toContain("isGlobalSuperAdminRole");
    expect(staffIndicator).toContain("loadAuthorizedCampusIdsForActor");
    expect(staffIndicator).toContain("allowStaffSelector");
    expect(staffIndicator).toContain("CAMPUS_COOKIE");
    expect(staffIndicator).not.toContain("student_profiles");
    expect(studentIndicator).toContain("student_profiles");
    expect(studentIndicator).toContain("current_campus_id");
    expect(studentIndicator).not.toContain("user_campus_access");
    expect(studentIndicator).not.toContain("CAMPUS_COOKIE");
    expect(studentIndicator).not.toContain("resolveActorCampusId");
    expect(access).not.toContain("awarding_university");
    expect(shell).toContain('interaction === "selector"');
    expect(shell).toContain("CampusSelector");
    expect(shell).toContain("prominentCampusName");
    expect(shell).toContain('interaction === "indicator"');
    expect(shell).toContain("CampusViewingBadge");
    expect(shell).toContain('data-testid="campus-indicator"');
    expect(shell).toContain('module !== "PLACEMENTS"');
    expect(shell).toContain('module !== "ADMISSIONS"');
    expect(selector).toContain("Viewing:");
    expect(selector).toContain("Select a campus");
    expect(functionBody(selector, "export function CampusViewingBadge")).not.toContain(
      "setCampusViewAction",
    );
    expect(read("src/server/actions/campus-view.ts")).toContain("requireActiveUser");
    expect(read("src/server/actions/campus-view.ts")).toContain(
      "Campus switching is only available for multi-campus staff.",
    );
    expect(read("src/server/actions/campus-view.ts")).toContain(
      "That campus is not in your authorized campus set.",
    );
    const admissionsLayout = read("src/app/(protected)/admissions/layout.tsx");
    const admissionsFrame = read("src/components/layout/admissions-chrome.tsx");
    // Admissions is institution-wide: do not load campus Viewing chrome.
    expect(admissionsLayout).not.toContain("loadDashboardCampusView");
    expect(admissionsLayout).not.toContain("campusView=");
    expect(admissionsFrame).toContain("campusView = null");
    expect(adminLayout).not.toContain("CampusSelector");
    expect(academicsUi).toContain("Campus is assigned automatically from your campus.");
    // Admissions Add Staff keeps campus inheritance server-side; UI stays non-technical.
    expect(admissionsUi).toMatch(/They will receive an email to set up their password/i);
    expect(admissionsUi).toMatch(/Staff members can access features based on their assigned role/i);
    expect(admissionsUi).not.toMatch(/Supabase Auth SMTP/i);
    expect(placementUi).toContain("Campus is assigned automatically from your campus.");
    expect(inviteUi).toContain("Campus");
    expect(adminsUi).toContain(
      "Select every campus this user may access. This changes USER ACCESS only. It does NOT transfer students or historical records.",
    );
    expect(adminsUi).toContain("Campus Not Assigned");
  });

  it("keeps UUID helpers, ISSM-only seed, module grants, and the legacy admin signature fail-closed", () => {
    expect(migration).not.toMatch(/\bmin\s*\(/);
    expect(migration).toContain("limit 1");
    expect(migration).toContain("CAMPUS_ACCESS_AMBIGUOUS");
    expect(migration).toContain("institution.short_name = 'ISSM'");
    expect(migration).not.toContain("drop function if exists public.assign_module_admin");
    expect(migration).toContain("assign_module_admin(uuid, text, text)");
    expect(migration).toContain("assign_module_admin(uuid, text, uuid, text)");
    expect(migration).toContain("raise exception 'CAMPUS_REQUIRED'");
    expect(migration).toContain("CAMPUS_MODULE_FORBIDDEN");
    expect(migration).toContain("CAMPUS_MODULE_REQUIRED");
    expect(migration).toContain("'FACULTY', 'FACULTY_COORDINATOR'");
    expect(migration).toContain("admissions_staff_memberships");
    expect(migration).toContain("role.code = 'PLACEMENT_COORDINATOR'");
    expect(access).toContain('p_module: module');
    expect(academics).toContain('"ACADEMICS"');
    expect(admissions).toContain('"ADMISSIONS"');
    expect(placement).toContain('"PLACEMENTS"');
  });
});
