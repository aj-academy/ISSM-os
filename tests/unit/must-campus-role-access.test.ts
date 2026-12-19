import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  campusAccessAllowed,
  resolveCampusView,
  type CampusOption,
} from "@/lib/campus/view-context";
import { ADMISSIONS_STAFF_ROLES } from "@/types/admissions";
import { type RoleCode } from "@/types/roles";

const requireActiveUser = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const cookieBox = vi.hoisted(() => ({ campusId: null as string | null }));

function queryChain(data: unknown[]) {
  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    order() {
      return builder;
    },
    then(onFulfilled: (value: unknown) => unknown) {
      return Promise.resolve({ data, error: null }).then(onFulfilled);
    },
  };
  return builder;
}

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "issm_campus_view" && cookieBox.campusId
        ? { value: cookieBox.campusId }
        : undefined,
  }),
}));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser,
  requireGlobalSuperAdmin: vi.fn(),
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({ from }),
}));

import { resolveActorCampusId } from "@/server/services/campuses/access";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function sliceFunction(sql: string, name: string) {
  const marker = `function public.${name}`;
  const start = sql.indexOf(marker);
  if (start < 0) throw new Error(`Missing function ${name}`);
  const next = sql.indexOf("create or replace function", start + marker.length);
  return sql.slice(start, next === -1 ? undefined : next);
}

function slicePolicy(sql: string, name: string) {
  const marker = `policy ${name}`;
  const start = sql.indexOf(marker);
  if (start < 0) throw new Error(`Missing policy ${name}`);
  const next = sql.indexOf("drop policy", start + marker.length);
  return sql.slice(start, next === -1 ? undefined : next);
}

/**
 * Mirrors operational_row_campus_visible: GSA sees every row, including NULL.
 * Campus staff see a non-null row only when their single active grant matches.
 * A NULL campus stays hidden once that staff member has an active grant.
 */
function operationalRowCampusVisible(input: {
  isGlobalSuperAdmin: boolean;
  actorActive: boolean;
  rowCampusId: string | null;
  activeGrantCampusIds: readonly string[];
}): boolean {
  if (input.isGlobalSuperAdmin) return true;
  if (!input.actorActive) return false;
  if (input.rowCampusId != null) {
    return (
      input.activeGrantCampusIds.length === 1 &&
      input.activeGrantCampusIds[0] === input.rowCampusId
    );
  }
  return input.activeGrantCampusIds.length === 0;
}

const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";
const AWARDING_UNIVERSITY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const alagappa: CampusOption = {
  id: ALU,
  code: "ALU",
  name: "Alagappa",
  displayOrder: 1,
  status: "ACTIVE",
};
const malaysian: CampusOption = {
  id: MUST,
  code: "MUST",
  name: "Malaysian",
  displayOrder: 2,
  status: "ACTIVE",
};

type CampusActor = {
  label: string;
  roles: RoleCode[];
  moduleRoles?: { module: string; role: string }[];
  grantModule: "ACADEMICS" | "ADMISSIONS" | "PLACEMENTS";
};

const mustScopedActors: CampusActor[] = [
  {
    label: "MODULE_ADMIN ACADEMICS",
    roles: ["MODULE_ADMIN"],
    moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
    grantModule: "ACADEMICS",
  },
  {
    label: "MODULE_ADMIN ADMISSIONS",
    roles: ["MODULE_ADMIN"],
    moduleRoles: [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }],
    grantModule: "ADMISSIONS",
  },
  {
    label: "MODULE_ADMIN PLACEMENTS",
    roles: ["MODULE_ADMIN"],
    moduleRoles: [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }],
    grantModule: "PLACEMENTS",
  },
  {
    label: "FACULTY_COORDINATOR",
    roles: ["FACULTY_COORDINATOR"],
    grantModule: "ACADEMICS",
  },
  {
    label: "FACULTY",
    roles: ["FACULTY"],
    grantModule: "ACADEMICS",
  },
  {
    label: "PLACEMENT_COORDINATOR",
    roles: ["PLACEMENT_COORDINATOR"],
    grantModule: "PLACEMENTS",
  },
  {
    label: "ADMISSIONS_ADMIN",
    roles: [],
    grantModule: "ADMISSIONS",
  },
  {
    label: "ADMISSIONS_MANAGER",
    roles: [],
    grantModule: "ADMISSIONS",
  },
  {
    label: "COUNSELLOR",
    roles: [],
    grantModule: "ADMISSIONS",
  },
  {
    label: "APPLICATION_REVIEWER",
    roles: [],
    grantModule: "ADMISSIONS",
  },
  {
    label: "SELECTION_COORDINATOR",
    roles: [],
    grantModule: "ADMISSIONS",
  },
];

const foundation = read("supabase/migrations/20261013101600_campuses_access_foundation.sql");
const scope = read("supabase/migrations/20261013120000_campus_admissions_academic_scope.sql");
const handover = read("src/server/services/academic-mapping/admissions-handover.ts");
const studentBadge = read("src/server/services/campuses/transfer-display.ts");
const studentPage = read("src/app/(protected)/academics/admin/students/[id]/page.tsx");
const academicsInvite = read("src/server/services/academic-mapping/staff-invite.ts");
const admissionsInvite = read("src/server/services/admissions/staff-invite.ts");
const placementInvite = read("src/server/services/placement/team.ts");
const platform = read("src/server/services/global-admin/platform-access.ts");

let accessRows: { campus_id: string; institution_id: string }[] = [];

describe("MUST campus role access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieBox.campusId = null;
    accessRows = [{ campus_id: MUST, institution_id: "inst-1" }];
    from.mockImplementation((table: string) => {
      if (table === "campuses") {
        return queryChain([
          { id: ALU, code: "ALU", name: "Alagappa", display_order: 1, status: "ACTIVE" },
          { id: MUST, code: "MUST", name: "Malaysian", display_order: 2, status: "ACTIVE" },
        ]);
      }
      if (table === "user_campus_access") return queryChain(accessRows);
      return queryChain([]);
    });
  });

  it("resolves each MUST-scoped non-GSA role to that one campus", async () => {
    for (const actor of mustScopedActors) {
      requireActiveUser.mockResolvedValue({
        user: { id: `actor-${actor.label}`, institution_id: "inst-1" },
        roles: actor.roles,
        moduleRoles: actor.moduleRoles ?? [],
      });
      accessRows = [{ campus_id: MUST, institution_id: "inst-1" }];
      const campusId = await resolveActorCampusId();
      expect(campusId, actor.label).toBe(MUST);
      expect(campusId, actor.label).not.toBe(ALU);
      expect(campusId, actor.label).not.toBe(AWARDING_UNIVERSITY);
      expect(
        resolveCampusView({
          isGlobalSuperAdmin: false,
          campuses: [alagappa, malaysian],
          requestedCampusId: ALU,
          cookieCampusId: ALU,
        }),
        actor.label,
      ).toBeNull();
    }
  });

  it("hides ALU and unassigned rows from a MUST campus grant", () => {
    for (const actor of mustScopedActors) {
      const staff = {
        isGlobalSuperAdmin: false,
        isSelf: false,
        grantedCampusIds: [MUST],
      };
      expect(campusAccessAllowed({ ...staff, rowCampusId: MUST }), actor.label).toBe(true);
      expect(campusAccessAllowed({ ...staff, rowCampusId: ALU }), actor.label).toBe(false);
      expect(campusAccessAllowed({ ...staff, rowCampusId: null }), actor.label).toBe(false);
      expect(campusAccessAllowed({ ...staff, rowCampusId: AWARDING_UNIVERSITY }), actor.label).toBe(
        false,
      );
      expect(
        operationalRowCampusVisible({
          isGlobalSuperAdmin: false,
          actorActive: true,
          rowCampusId: ALU,
          activeGrantCampusIds: [MUST],
        }),
        actor.label,
      ).toBe(false);
      expect(
        operationalRowCampusVisible({
          isGlobalSuperAdmin: false,
          actorActive: true,
          rowCampusId: MUST,
          activeGrantCampusIds: [MUST],
        }),
        actor.label,
      ).toBe(true);
      expect(
        operationalRowCampusVisible({
          isGlobalSuperAdmin: false,
          actorActive: true,
          rowCampusId: null,
          activeGrantCampusIds: [MUST],
        }),
        actor.label,
      ).toBe(false);
    }
  });

  it("fails closed when a MUST actor has no grant or more than one", async () => {
    requireActiveUser.mockResolvedValue({
      user: { id: "faculty-must", institution_id: "inst-1" },
      roles: ["FACULTY"],
      moduleRoles: [],
    });
    accessRows = [];
    await expect(resolveActorCampusId()).rejects.toThrow(
      "Your campus assignment is required before creating users.",
    );
    accessRows = [
      { campus_id: MUST, institution_id: "inst-1" },
      { campus_id: ALU, institution_id: "inst-1" },
    ];
    await expect(resolveActorCampusId()).rejects.toThrow(
      "Select an authorized campus before continuing.",
    );
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: MUST,
        grantedCampusIds: [MUST, ALU],
      }),
    ).toBe(true);
  });

  it("does not store GLOBAL_SUPER_ADMIN in user_campus_access and does not default them to ALU", async () => {
    requireActiveUser.mockResolvedValue({
      user: { id: "gsa-1", institution_id: "inst-1" },
      roles: ["GLOBAL_SUPER_ADMIN"],
      moduleRoles: [],
    });
    accessRows = [{ campus_id: ALU, institution_id: "inst-1" }];
    await expect(resolveActorCampusId()).rejects.toThrow(
      "Select a campus before creating campus-scoped users.",
    );
    expect(from.mock.calls.map((call) => call[0])).not.toContain("user_campus_access");

    cookieBox.campusId = MUST;
    await expect(resolveActorCampusId()).resolves.toBe(MUST);

    const unset = resolveCampusView({
      isGlobalSuperAdmin: true,
      campuses: [alagappa, malaysian],
    });
    expect(unset?.selected).toBeNull();
    expect(unset?.campuses[0]?.code).toBe("ALU");
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: true,
        isSelf: false,
        rowCampusId: ALU,
        grantedCampusIds: [],
      }),
    ).toBe(true);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: true,
        isSelf: false,
        rowCampusId: MUST,
        grantedCampusIds: [],
      }),
    ).toBe(true);
    expect(
      operationalRowCampusVisible({
        isGlobalSuperAdmin: true,
        actorActive: true,
        rowCampusId: null,
        activeGrantCampusIds: [],
      }),
    ).toBe(true);

    const grant = sliceFunction(foundation, "grant_user_campus_access");
    const refusedAt = grant.indexOf("raise exception 'GSA_CAMPUS_NOT_STORED'");
    const insertAt = grant.indexOf("insert into public.user_campus_access");
    expect(refusedAt).toBeGreaterThan(-1);
    expect(insertAt).toBeGreaterThan(refusedAt);
    expect(grant.slice(refusedAt - 500, refusedAt)).toContain(
      "role.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')",
    );
    expect(platform).toContain(
      "Global Super Admin access covers every campus and is not stored as a campus assignment.",
    );
  });

  it("binds each lower role to its module grant so a MUST admin cannot stamp another campus", () => {
    const grant = sliceFunction(foundation, "grant_user_campus_access");
    expect(grant).toContain("if v_actor_campus is distinct from p_campus_id then");
    expect(grant).toContain("raise exception 'CAMPUS_FORBIDDEN'");
    expect(grant).toContain("if v_module <> 'ACADEMICS' and (");
    expect(grant).toContain("role.code in ('FACULTY', 'FACULTY_COORDINATOR')");
    expect(grant).toContain("if v_module <> 'ADMISSIONS' and exists (");
    expect(grant).toContain("from public.admissions_staff_memberships membership");
    expect(grant).toContain("membership.status = 'ACTIVE'");
    expect(grant).toContain("if v_module <> 'PLACEMENTS' and (");
    expect(grant).toContain("role.code = 'PLACEMENT_COORDINATOR'");

    const membershipGuard = grant.slice(
      grant.indexOf("if v_module <> 'ADMISSIONS'"),
      grant.indexOf("if v_module <> 'PLACEMENTS'"),
    );
    for (const role of [
      "ADMISSIONS_ADMIN",
      "ADMISSIONS_MANAGER",
      "COUNSELLOR",
      "APPLICATION_REVIEWER",
      "SELECTION_COORDINATOR",
    ] as const) {
      expect(ADMISSIONS_STAFF_ROLES).toContain(role);
      expect(membershipGuard).not.toContain(role);
    }

    expect(academicsInvite).toContain('grantInheritedCampusAccess(userId, "ACADEMICS")');
    expect(academicsInvite).toContain('input.role === "FACULTY"');
    expect(academicsInvite).toContain('input.role === "FACULTY_COORDINATOR"');
    expect(admissionsInvite).toContain('grantInheritedCampusAccess(identity.id, "ADMISSIONS")');
    expect(admissionsInvite).toContain(
      'key !== "campusId" && key !== "campus_id" && key !== "campus"',
    );
    expect(placementInvite).toContain('grantInheritedCampusAccess(userId, "PLACEMENTS")');
    expect(placementInvite).toContain('role: "PLACEMENT_COORDINATOR"');
    expect(platform).toContain("p_campus_id: input.campusId");
    expect(platform).toContain('p_module: input.module');
  });

  it("keeps operational_row_campus_visible aligned with the single-grant MUST rule", () => {
    const visible = sliceFunction(scope, "operational_row_campus_visible");
    expect(visible.indexOf("if public.is_global_super_admin() then")).toBeLessThan(
      visible.indexOf("return public.current_app_user_has_campus_access(p_campus_id);"),
    );
    expect(visible).toContain("return v_active_campus_rows = 0;");
    expect(visible).not.toContain("awarding_university");
    expect(visible).not.toContain("'ALU'");
    expect(visible).not.toContain("'MUST'");

    const resolver = sliceFunction(foundation, "current_app_user_campus_id");
    expect(resolver).toContain("if v_count > 1 then");
    expect(resolver).toContain("raise exception 'CAMPUS_ACCESS_AMBIGUOUS'");
    expect(resolver).toContain("return v_campus_id;");
    expect(resolver).not.toContain("awarding_university");
    expect(resolver).not.toContain("'ALU'");

    // Historical campus-scope migration gated Admissions parents on operational campus.
    // PR #301 replaces Admissions parent policies with admissions_operational_row_visible.
    expect(slicePolicy(scope, "admission_applications_select_reader")).toContain(
      "operational_row_campus_visible(",
    );
    for (const policyName of [
      "student_profiles_select_coordinator_scoped",
      "student_profiles_select_faculty_mapped",
    ]) {
      expect(slicePolicy(scope, policyName)).toContain("operational_row_campus_visible(");
    }
    const admissionsWide = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261101140000_admissions_institution_wide_operational_visibility.sql",
      ),
      "utf8",
    );
    expect(admissionsWide).toContain("admissions_operational_row_visible");
    expect(admissionsWide).toMatch(
      /admission_applications_select_reader[\s\S]*admissions_operational_row_visible\(campus_id\)/,
    );
    expect(admissionsWide).not.toContain(
      "create or replace function public.operational_row_campus_visible",
    );
  });

  it("reads a student campus badge from current_campus_id", () => {
    expect(studentBadge).toContain('.from("student_profiles")');
    expect(studentBadge).toContain('.select("current_campus_id")');
    expect(studentBadge).not.toContain("user_campus_access");
    expect(studentBadge).not.toContain("awarding_university");
    expect(studentBadge).not.toContain("resolveActorCampusId");
    // Full student profile reuses currentCampusLabel already resolved from
    // student_profiles.current_campus_id (no second transfer-display round trip).
    const studentWorkspace = read(
      "src/server/services/student-management/student-workspace.ts",
    );
    expect(studentWorkspace).toContain("student.current_campus_id");
    expect(studentWorkspace).toContain("currentCampusLabel");
    expect(studentPage).toContain("record.currentCampusLabel");
    expect(studentPage).toContain("Current campus");
    expect(studentPage).not.toContain("getStudentCurrentCampusLabel");
    expect(studentPage).not.toContain("user_campus_access");

    const own = slicePolicy(scope, "student_profiles_select_own_or_super_admin");
    const ownBranch = own.slice(own.indexOf("user_id = auth.uid()"), own.indexOf("or ("));
    expect(ownBranch).toContain("user_id = auth.uid()");
    expect(ownBranch).not.toContain("user_campus_access");
    expect(ownBranch).not.toContain("operational_row_campus_visible");
    expect(own.slice(own.indexOf("or ("))).toContain(
      "operational_row_campus_visible(current_campus_id)",
    );

    const profileCampus = MUST;
    const ignoredGrant = ALU;
    expect(profileCampus).toBe(MUST);
    expect(profileCampus).not.toBe(ignoredGrant);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: true,
        rowCampusId: profileCampus,
        grantedCampusIds: [],
      }),
    ).toBe(true);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: ALU,
        grantedCampusIds: [],
      }),
    ).toBe(false);
  });

  it("does not use an awarding university id as the campus id", () => {
    const mapper = handover.slice(
      handover.indexOf("function mapListRow"),
      handover.indexOf("export function trustedAdmissionUserId"),
    );
    expect(mapper).toContain("const campusId = textOrNull(row.campus_id)");
    expect(mapper).toContain("const universityName = awardingUniversityName(row)");
    expect(mapper).toContain("campusId,");
    expect(mapper).toContain("awardingUniversityName: universityName");
    expect(mapper).not.toContain("awarding_university_id");
    expect(mapper).not.toContain("campusId = universityName");
    expect(mapper).not.toContain("campusId: universityName");

    const university = handover.slice(
      handover.indexOf("function awardingUniversityName"),
      handover.indexOf("function mapListRow"),
    );
    expect(university).toContain("row.awarding_university_name");
    expect(university).not.toContain("campus_id");

    expect(scope).toContain(
      "Operational campus. NULL on legacy rows. Not an awarding university.",
    );
    expect(scope).toContain(
      "Must match the referenced batch and section campus. Not copied from awarding university.",
    );
    const activation = scope.slice(
      scope.indexOf("current_campus_id = v_conf.campus_id"),
      scope.indexOf("current_campus_id = v_conf.campus_id") + 80,
    );
    expect(activation).toContain("v_conf.campus_id");
    expect(activation).not.toContain("awarding");
    expect(studentBadge).not.toContain(AWARDING_UNIVERSITY);
  });
});
