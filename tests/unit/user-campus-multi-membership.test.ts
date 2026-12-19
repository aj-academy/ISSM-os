import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildSoftDeskAuthKey,
  buildSoftDeskPageKey,
  clearAllSoftDeskCaches,
  SoftDeskPageCache,
} from "@/lib/academics/soft-desk-page-cache";
import {
  campusAccessAllowed,
  resolveAuthorizedOperationalCampusId,
  resolveCampusView,
} from "@/lib/campus/view-context";
import { resolveUserCampusEditPolicy } from "@/lib/super-admin/campus-membership-policy";

vi.mock("server-only", () => ({}));

import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";

const collidedPath = join(
  process.cwd(),
  "supabase/migrations/20261208180000_user_campus_multi_membership.sql",
);
const migrationPath = join(
  process.cwd(),
  "supabase/migrations/20261210110000_user_campus_multi_membership.sql",
);
const migration = readFileSync(migrationPath, "utf8");

function extractBetween(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  if (start < 0) throw new Error(`Missing marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}

describe("user campus multi-membership migration", () => {
  it("resolves migration version collision without leaving 20261208180000", () => {
    expect(existsSync(collidedPath)).toBe(false);
    expect(existsSync(migrationPath)).toBe(true);
  });

  it("replaces one-active-per-user with one-active-per-user-campus", () => {
    expect(migration).toContain("drop index if exists public.user_campus_access_one_active_uidx");
    expect(migration).toContain("user_campus_access_one_active_user_campus_uidx");
    expect(migration).toContain("on public.user_campus_access (user_id, campus_id)");
  });

  it("authorizes by membership set and adds revoke", () => {
    expect(migration).toContain("current_app_user_has_any_active_campus");
    expect(migration).toContain("revoke_user_campus_access");
    expect(migration).toContain("CAMPUS_LAST_MEMBERSHIP");
    expect(migration).not.toMatch(
      /create or replace function public\.current_app_user_campus_id[\s\S]*CAMPUS_ACCESS_AMBIGUOUS/,
    );
  });

  it("avoids unsupported min(uuid) and uses deterministic campus pick", () => {
    expect(migration).not.toMatch(/min\(\s*access_row\.campus_id\s*\)/);
    expect(migration).toContain("order by access_row.campus_id");
    expect(migration).toContain("limit 1");
  });

  it("correlates target membership, batch, and section to the same campus in user_role_scopes_academic_admin_campus", () => {
    const policy = extractBetween(
      migration,
      "create policy user_role_scopes_academic_admin_campus",
      "comment on function public.operational_row_campus_visible",
    );
    const [usingClause, withCheckClause] = policy.split("with check (");
    expect(usingClause).toBeDefined();
    expect(withCheckClause).toBeDefined();

    for (const clause of [usingClause, withCheckClause]) {
      expect(clause).toContain("access_row.campus_id = batch.campus_id");
      expect(clause).toContain("section.campus_id = batch.campus_id");
      expect(clause).toContain("section.batch_id = batch.id");
      expect(clause).toContain("public.current_app_user_has_campus_access(batch.campus_id)");
      expect(clause).toContain("batch.institution_id = public.current_app_user_institution_id()");
      expect(clause).toContain("target_role.code = 'FACULTY_COORDINATOR'");
      expect(clause).toContain("public.user_id_data_class_visible(user_role.user_id)");
      expect(clause).toContain("access_row.effective_from <= now()");
      expect(clause).toContain("access_row.effective_to is null or access_row.effective_to > now()");
      expect(clause).not.toContain("current_app_user_has_campus_access(access_row.campus_id)");
      expect(clause).not.toContain("current_app_user_has_campus_access(section.campus_id)");
    }
    expect(withCheckClause).toContain("user_role.status = 'ACTIVE'");
  });

  it("patches all 4 faculty mapping RPCs and handover dependents for membership auth", () => {
    expect(migration).toContain("faculty_profiles_select_academic_admin_campus");
    expect(migration).toContain("faculty_profiles_write_academic_admin_campus");
    expect(migration).toContain("create or replace function public.list_faculty_mapping_options()");
    expect(migration).toContain(
      "create or replace function public.list_faculty_mapping_options(p_campus_id uuid)",
    );
    expect(migration).toContain(
      "create or replace function public.faculty_is_selectable_for_mapping(p_faculty_profile_id uuid)",
    );
    expect(migration).toMatch(
      /create or replace function public\.faculty_is_selectable_for_mapping\(\s*p_faculty_profile_id uuid,\s*p_campus_id uuid/,
    );

    const mappingSection = extractBetween(
      migration,
      "create or replace function public.list_faculty_mapping_options()",
      "-- Handover campus gate patched below",
    );
    expect(mappingSection.match(/user_id_data_class_visible\(fp\.user_id\)/g)?.length).toBe(4);
    expect(mappingSection.match(/effective_from <= now\(\)/g)?.length).toBeGreaterThanOrEqual(6);
    expect(mappingSection.match(/effective_to is null or access_row\.effective_to > now\(\)/g)?.length).toBeGreaterThanOrEqual(6);
    expect(migration).toContain("current_app_user_has_campus_access(v_conf.campus_id)");
  });

  it("preserves 6-parameter handover core and its execute revocation", () => {
    expect(migration).toMatch(
      /create or replace function public\._finalize_admission_student_handover_core\(\s*p_confirmation_id uuid,\s*p_user_id uuid,\s*p_register_number text,\s*p_batch_id uuid,\s*p_semester_id uuid,\s*p_section_id uuid\s*\)/,
    );
    expect(migration).toMatch(
      /revoke all on function public\._finalize_admission_student_handover_core\(uuid, uuid, text, uuid, uuid, uuid\)\s+from public, anon, authenticated;/,
    );
  });

  it("hardens revoke with locks, data-class, cross-module, effective-window, and privileged guards", () => {
    const revokeBody = extractBetween(
      migration,
      "create or replace function public.revoke_user_campus_access(",
      "revoke all on function public.revoke_user_campus_access",
    );
    expect(revokeBody).toContain("for update");
    expect(revokeBody).toContain("user_id_data_class_visible");
    expect(revokeBody).toContain("CAMPUS_MODULE_FORBIDDEN");
    expect(revokeBody).toContain("GSA_CAMPUS_NOT_STORED");
    expect(revokeBody).toContain("admissions_staff_memberships");
    expect(revokeBody).toContain("PLACEMENT_COORDINATOR");
    expect(revokeBody).toContain("other.effective_from <= now()");
    expect(revokeBody).toContain("other.effective_to is null or other.effective_to > now()");
  });

  it("keeps admissions/placements single-campus grant guard", () => {
    expect(migration).toContain("ADMISSIONS");
    expect(migration).toContain("PLACEMENTS");
    expect(migration).toContain("CAMPUS_MISMATCH");
    expect(migration).toContain("Single-campus reassignment for non-Academics staff");
  });
});

describe("campus access helpers for multi-membership", () => {
  it("allows any granted campus membership", () => {
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: "must",
        grantedCampusIds: ["alu", "must"],
      }),
    ).toBe(true);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: "other",
        grantedCampusIds: ["alu", "must"],
      }),
    ).toBe(false);
  });

  it("resolves operational campus from cookie within authorized set", () => {
    expect(
      resolveAuthorizedOperationalCampusId({
        authorizedCampusIds: ["alu", "must"],
        cookieCampusId: "must",
      }),
    ).toBe("must");
    expect(
      resolveAuthorizedOperationalCampusId({
        authorizedCampusIds: ["alu", "must"],
        cookieCampusId: "foreign",
      }),
    ).toBeNull();
    expect(
      resolveAuthorizedOperationalCampusId({
        authorizedCampusIds: ["alu"],
        cookieCampusId: null,
      }),
    ).toBe("alu");
  });

  it("exposes staff campus selector when allowed", () => {
    const view = resolveCampusView({
      isGlobalSuperAdmin: false,
      allowStaffSelector: true,
      campuses: [
        { id: "alu", code: "ALU", name: "Alagappa", displayOrder: 1, status: "ACTIVE" },
        { id: "must", code: "MUST", name: "Malaysian", displayOrder: 2, status: "ACTIVE" },
      ],
      cookieCampusId: "alu",
    });
    expect(view?.interaction).toBe("selector");
    expect(view?.selected?.id).toBe("alu");
    expect(view?.campuses).toHaveLength(2);
  });

  it("rejects expired and future campus memberships in effective-window check", () => {
    const now = Date.parse("2026-12-09T12:00:00.000Z");
    expect(
      isCampusMembershipCurrentlyEffective(
        { effective_from: "2026-12-01T00:00:00.000Z", effective_to: null },
        now,
      ),
    ).toBe(true);
    expect(
      isCampusMembershipCurrentlyEffective(
        { effective_from: "2026-12-01T00:00:00.000Z", effective_to: "2026-12-10T00:00:00.000Z" },
        now,
      ),
    ).toBe(true);
    expect(
      isCampusMembershipCurrentlyEffective(
        { effective_from: "2026-12-01T00:00:00.000Z", effective_to: "2026-12-09T12:00:00.000Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isCampusMembershipCurrentlyEffective(
        { effective_from: "2026-12-09T12:00:01.000Z", effective_to: null },
        now,
      ),
    ).toBe(false);
  });
});

describe("SoftDesk cache multi-campus and scope isolation", () => {
  it("isolates keys by userId, sessionId, campusId, role, rolesSignature, and dataClass", () => {
    const base = {
      userId: "user-1",
      sessionId: "sess-1",
      institutionId: "inst-1",
      campusId: "alu",
      role: "MODULE_ADMIN",
      rolesSignature: "ACADEMICS.MODULE_ADMIN",
      module: "ACADEMICS",
      dataClass: "REAL",
    };
    const keyAlu = buildSoftDeskAuthKey(base);
    expect(keyAlu).not.toBe(buildSoftDeskAuthKey({ ...base, campusId: "must" }));
    expect(keyAlu).not.toBe(buildSoftDeskAuthKey({ ...base, userId: "user-2" }));
    expect(keyAlu).not.toBe(buildSoftDeskAuthKey({ ...base, sessionId: "sess-2" }));
    expect(keyAlu).not.toBe(buildSoftDeskAuthKey({ ...base, role: "FACULTY_COORDINATOR" }));
    expect(keyAlu).not.toBe(
      buildSoftDeskAuthKey({ ...base, rolesSignature: "ACADEMICS.FACULTY_COORDINATOR" }),
    );
    expect(keyAlu).not.toBe(buildSoftDeskAuthKey({ ...base, dataClass: "TEST" }));
  });

  it("clears on campus switch, rejects cross-campus writes, and discards stale in-flight loads", async () => {
    const cache = new SoftDeskPageCache<{ id: string }>();
    const authAlu = buildSoftDeskAuthKey({
      userId: "user-1",
      sessionId: "sess-1",
      institutionId: "inst-1",
      campusId: "alu",
      role: "MODULE_ADMIN",
      rolesSignature: "ACADEMICS.MODULE_ADMIN",
      module: "ACADEMICS",
      dataClass: "REAL",
    });
    const authMust = buildSoftDeskAuthKey({
      userId: "user-1",
      sessionId: "sess-1",
      institutionId: "inst-1",
      campusId: "must",
      role: "MODULE_ADMIN",
      rolesSignature: "ACADEMICS.MODULE_ADMIN",
      module: "ACADEMICS",
      dataClass: "REAL",
    });

    cache.bindAuthKey(authAlu);
    const aluKey = buildSoftDeskPageKey({ authKey: authAlu, resource: "students" }, { page: 1 });
    const mustKey = buildSoftDeskPageKey({ authKey: authMust, resource: "students" }, { page: 1 });

    // Cross-campus write is rejected while bound to ALU.
    cache.set(mustKey, { rows: [{ id: "foreign" }], total: 1 });
    expect(cache.get(mustKey)).toBeNull();

    // Valid write succeeds, then clears on campus switch.
    cache.set(aluKey, { rows: [{ id: "alu-1" }], total: 1 });
    expect(cache.get(aluKey)?.rows).toEqual([{ id: "alu-1" }]);

    cache.bindAuthKey(authMust);
    expect(cache.get(aluKey)).toBeNull();

    // Stale in-flight load resolved after campus switch or clearAllSoftDeskCaches is discarded.
    let resolveLoad!: (value: { rows: Array<{ id: string }>; total: number }) => void;
    const pending = cache.load(
      mustKey,
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );
    clearAllSoftDeskCaches();
    resolveLoad({ rows: [{ id: "stale-must" }], total: 1 });
    expect(await pending).toBeNull();
    expect(cache.get(mustKey)).toBeNull();

    let resolveSwitchLoad!: (value: { rows: Array<{ id: string }>; total: number }) => void;
    const pendingBeforeSwitch = cache.load(
      mustKey,
      () =>
        new Promise((resolve) => {
          resolveSwitchLoad = resolve;
        }),
    );
    cache.bindAuthKey(authAlu);
    resolveSwitchLoad({ rows: [{ id: "stale-before-switch" }], total: 1 });
    expect(await pendingBeforeSwitch).toBeNull();
    expect(cache.get(mustKey)).toBeNull();

    cache.dispose();
  });
});

describe("GSA Users multi-campus integration", () => {
  const usersWorkspace = readFileSync(
    join(process.cwd(), "src/components/super-admin/users-workspace.tsx"),
    "utf8",
  );
  const moduleAdminsWorkspace = readFileSync(
    join(process.cwd(), "src/components/super-admin/module-admins-workspace.tsx"),
    "utf8",
  );
  const platformAccess = readFileSync(
    join(process.cwd(), "src/server/services/global-admin/platform-access.ts"),
    "utf8",
  );
  const superAdminActions = readFileSync(
    join(process.cwd(), "src/server/actions/super-admin-platform.ts"),
    "utf8",
  );
  const iconAction = readFileSync(
    join(process.cwd(), "src/components/super-admin/super-admin-icon-action.tsx"),
    "utf8",
  );

  it("classifies campus edit eligibility accurately across roles and modules", () => {
    expect(
      resolveUserCampusEditPolicy({
        platform_roles: [],
        module_access: ["ACADEMICS"],
        module_roles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: true, mode: "multi", module: "ACADEMICS" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["FACULTY_COORDINATOR"],
        module_access: ["ACADEMICS"],
        module_roles: [],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: true, mode: "multi", module: "ACADEMICS" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["FACULTY"],
        module_access: ["ACADEMICS"],
        module_roles: [],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: true, mode: "multi", module: "ACADEMICS" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: [],
        module_access: ["ADMISSIONS"],
        module_roles: [],
        admissions_roles: ["COUNSELLOR"],
      }),
    ).toMatchObject({ editable: true, mode: "single", module: "ADMISSIONS" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["PLACEMENT_COORDINATOR"],
        module_access: ["PLACEMENTS"],
        module_roles: [],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: true, mode: "multi", module: "PLACEMENTS" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: [],
        module_access: ["PLACEMENTS"],
        module_roles: [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: true, mode: "multi", module: "PLACEMENTS" });

    // Mixed Academics + Placements stays restricted to a single campus.
    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["FACULTY", "PLACEMENT_COORDINATOR"],
        module_access: ["ACADEMICS", "PLACEMENTS"],
        module_roles: [],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: true, mode: "single" });

    // Mixed Admissions + Placements stays restricted to a single campus.
    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["PLACEMENT_COORDINATOR"],
        module_access: ["ADMISSIONS", "PLACEMENTS"],
        module_roles: [],
        admissions_roles: ["COUNSELLOR"],
      }),
    ).toMatchObject({ editable: true, mode: "single" });

    // Mixed-module users cannot acquire multi-campus access.
    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["FACULTY"],
        module_access: ["ACADEMICS", "ADMISSIONS"],
        module_roles: [],
        admissions_roles: ["PANEL_MEMBER"],
      }),
    ).toMatchObject({ editable: true, mode: "single" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["GLOBAL_SUPER_ADMIN"],
        module_access: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
        module_roles: [],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: false, mode: "none" });

    expect(
      resolveUserCampusEditPolicy({
        platform_roles: ["STUDENT"],
        module_access: ["ACADEMICS"],
        module_roles: [],
        admissions_roles: [],
      }),
    ).toMatchObject({ editable: false, mode: "none" });
  });

  it("wires Edit icon, preselected campus checkboxes, single-campus fallback, and cache clearing in Users workspace", () => {
    expect(iconAction).toContain("edit: Pencil");
    expect(usersWorkspace).toContain('icon="edit"');
    expect(usersWorkspace).toContain('data-action="EDIT"');
    expect(usersWorkspace).toContain("syncUserCampusMembershipsAction");
    expect(usersWorkspace).toContain("clearAllSoftDeskCaches");
    expect(usersWorkspace).toContain("resolveUserCampusEditPolicy");
    expect(usersWorkspace).toContain('type="checkbox"');
    expect(usersWorkspace).toContain('aria-label="Campus"');
  });

  it("derives campus_ids, filters effective window, and checks server-side eligibility in platform-access", () => {
    expect(platformAccess).toContain("campus_ids: string[]");
    expect(platformAccess).toContain("isCampusMembershipCurrentlyEffective");
    expect(platformAccess).toContain("resolveUserCampusEditPolicy");
    expect(platformAccess).toContain("CAMPUS_MISMATCH");
    expect(platformAccess).toContain(
      "Multi-campus access is only allowed for Academics-only or Placements-only staff.",
    );
    expect(platformAccess).toContain(
      "Admissions and mixed-module staff may have only one campus.",
    );
  });

  it("retains Module Admins campus management and invalidates SoftDesk & RSC caches", () => {
    expect(moduleAdminsWorkspace).toContain("syncUserCampusMembershipsAction");
    expect(moduleAdminsWorkspace).toContain("clearAllSoftDeskCaches");
    expect(superAdminActions).toContain('revalidatePath("/academics", "layout")');
    expect(superAdminActions).toContain('revalidatePath("/coordinator", "layout")');
    expect(superAdminActions).toContain('revalidatePath("/faculty", "layout")');
    expect(superAdminActions).toContain('revalidatePath("/placements", "layout")');
  });
});

describe("phase 1 & 2 multi-campus dashboard, desk isolation, and SoftDesk cache partitioning", () => {
  it("partitions SoftDeskPageCache across campus switches and wipes on non-campus identity changes", async () => {
    const { SoftDeskPageCache } = await import("@/lib/academics/soft-desk-page-cache");
    const cache = new SoftDeskPageCache<string>();

    const authAlu = "user-1:sess-1:inst-1:campus-alu:MODULE_ADMIN:ACADEMICS:TEST";
    const authMust = "user-1:sess-1:inst-1:campus-must:MODULE_ADMIN:ACADEMICS:TEST";
    const authReal = "user-1:sess-1:inst-1:campus-alu:MODULE_ADMIN:ACADEMICS:REAL";
    const authOtherUser = "user-2:sess-1:inst-1:campus-alu:MODULE_ADMIN:ACADEMICS:TEST";

    const aluKey = `${authAlu}|overview`;
    const mustKey = `${authMust}|overview`;

    cache.bindAuthKey(authAlu);
    cache.set(aluKey, { rows: ["alu-data"], total: 1 });
    expect(cache.get(aluKey)?.rows).toEqual(["alu-data"]);

    // Switching only the campusId segment retains ALU cache entry while hiding it during MUST view
    cache.bindAuthKey(authMust);
    expect(cache.get(aluKey)).toBeNull();
    cache.set(mustKey, { rows: ["must-data"], total: 1 });
    expect(cache.get(mustKey)?.rows).toEqual(["must-data"]);

    // Switching back to ALU restores the cached ALU entry
    cache.bindAuthKey(authAlu);
    expect(cache.get(aluKey)?.rows).toEqual(["alu-data"]);

    // Changing REAL/TEST classification wipes all cached entries
    cache.bindAuthKey(authReal);
    cache.bindAuthKey(authAlu);
    expect(cache.get(aluKey)).toBeNull();

    // Changing userId also wipes all cached entries
    cache.set(aluKey, { rows: ["alu-data-2"], total: 1 });
    cache.bindAuthKey(authOtherUser);
    cache.bindAuthKey(authAlu);
    expect(cache.get(aluKey)).toBeNull();
  });

  it("enforces selected-campus isolation in dashboard, faculty, masters, assessments, attendance, and campus-view API", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = process.cwd();

    const dashboardSvc = readFileSync(
      join(root, "src/server/services/dashboard/super-admin-dashboard.ts"),
      "utf8"
    );
    expect(dashboardSvc).toContain("assertExpectedSoftDeskCampusScope");
    expect(dashboardSvc).toContain("listCampusFacultyUserIds");
    expect(dashboardSvc).toContain("countSectionScopedExact");
    expect(dashboardSvc).toContain("loadAcademicOpsSnapshot");
    expect(dashboardSvc).toContain("loadTodaysClassesMetric");

    const facultySvc = readFileSync(
      join(root, "src/server/services/faculty-management/faculty.ts"),
      "utf8"
    );
    expect(facultySvc).toContain("facultyUserIdsOnCampus");
    expect(facultySvc).toContain("applyFacultySearchFilter");
    expect(facultySvc).toContain("isCampusMembershipCurrentlyEffective");

    const mastersSvc = readFileSync(
      join(root, "src/server/services/academic-masters/list.ts"),
      "utf8"
    );
    expect(mastersSvc).toContain("resolveMasterCampusFilterId");

    const campusViewRoute = readFileSync(
      join(root, "src/app/api/campus-view/route.ts"),
      "utf8"
    );
    expect(campusViewRoute).toContain("activeCampusIds");
    expect(campusViewRoute).toContain("CAMPUS_COOKIE");
    expect(campusViewRoute).toContain('status", "ACTIVE"');
  });

  it("validates Placements multi-campus migration proposal, exact rollback, and service campus scoping", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = process.cwd();

    const forwardSql = readFileSync(
      join(root, "supabase/migrations/20261210120000_placements_multi_campus_membership.sql"),
      "utf8",
    );
    expect(forwardSql).toContain("create or replace function public.grant_user_campus_access(");
    expect(forwardSql).toContain("create or replace function public.revoke_user_campus_access(");
    expect(forwardSql).toContain("v_target_is_placements");
    expect(forwardSql).toContain("and not v_target_is_admissions and not v_target_is_academics");
    expect(forwardSql).toContain("elsif not v_is_gsa and v_module = 'ADMISSIONS' and v_other_count > 0");
    expect(forwardSql).toContain("public.is_placements_admin() and v_target_is_placements and not v_target_is_academics");
    expect(forwardSql).toContain("raise exception 'CAMPUS_LAST_MEMBERSHIP';");
    expect(forwardSql).toContain("raise exception 'GSA_CAMPUS_NOT_STORED';");
    expect(forwardSql).toContain("public.user_id_data_class_visible(p_user_id)");
    expect(forwardSql).not.toMatch(/getClaims/i);

    const rollbackSql = readFileSync(
      join(root, "docs/performance/evidence/20261210120000_placements_multi_campus_membership_rollback.sql"),
      "utf8",
    );
    expect(rollbackSql).toContain("elsif not v_is_gsa and v_module in ('ADMISSIONS', 'PLACEMENTS') and v_other_count > 0");
    expect(rollbackSql).toContain("if not v_is_gsa and not public.is_academic_admin() then");

    const scopedServices = [
      "src/server/services/placement/dashboard-summary.ts",
      "src/server/services/placement/student-dataset.ts",
      "src/server/services/placement/candidate-pool.ts",
      "src/server/services/placement/eligibility.ts",
      "src/server/services/placement/registrations.ts",
      "src/server/services/placement/attendance.ts",
      "src/server/services/placement/assessments.ts",
      "src/server/services/placement/selection-stages.ts",
      "src/server/services/placement/drive-round-roster.ts",
      "src/server/services/placement/interviews.ts",
      "src/server/services/placement/final-selection.ts",
      "src/server/services/placement/offers.ts",
      "src/server/services/placement/offers-joining-roster.ts",
      "src/server/services/placement/offer-letters.ts",
      "src/server/services/placement/joinings.ts",
      "src/server/services/placement/reports.ts",
    ];
    for (const rel of scopedServices) {
      const content = readFileSync(join(root, rel), "utf8");
      expect(content, `${rel} must use resolvePlacementSelectedCampusContext`).toContain(
        "resolvePlacementSelectedCampusContext",
      );
    }

    // Intentionally shared institutional masters must remain institution-wide.
    for (const sharedRel of [
      "src/server/services/placement/companies.ts",
      "src/server/services/placement/drives.ts",
      "src/server/services/placement/mentors.ts",
    ]) {
      const sharedContent = readFileSync(join(root, sharedRel), "utf8");
      expect(sharedContent).not.toContain("resolvePlacementSelectedCampusContext");
    }
  });

  it("integrates campus_dashboard_overview_counts RPC with safe fallback and preserves optimized student_profiles policies in rollback", async () => {
    const root = process.cwd();
    const perfForwardSql = readFileSync(
      join(root, "supabase/migrations/20261210130000_academics_multi_campus_rls_and_overview_rpc.sql"),
      "utf8",
    );
    expect(perfForwardSql).toContain("create or replace function public.campus_dashboard_overview_counts(");
    expect(perfForwardSql).toContain("security invoker");

    const perfRollbackSql = readFileSync(
      join(root, "docs/performance/evidence/20261210130000_academics_multi_campus_rls_and_overview_rpc_rollback.sql"),
      "utf8",
    );
    expect(perfRollbackSql).toContain("(select public.current_app_user_is_active())");
    expect(perfRollbackSql).toContain("(select auth.uid())");
    expect(perfRollbackSql).toContain("(select public.current_faculty_profile_id()) is not null");
    expect(perfRollbackSql).toContain("drop function if exists public.campus_dashboard_overview_counts(uuid);");

    const mockRpc = vi.fn();
    const mockFrom = vi.fn((table: string) => {
      if (table === "user_campus_access") {
        const chain: Record<string, unknown> = {};
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.limit = vi.fn(() =>
          Promise.resolve({
            data: [
              { user_id: "fac-1", effective_from: "2020-01-01T00:00:00Z", effective_to: null },
              { user_id: "fac-2", effective_from: "2020-01-01T00:00:00Z", effective_to: null },
            ],
            error: null,
          }),
        );
        return chain;
      }
      if (table === "faculty_profiles") {
        const chain: Record<string, unknown> = {};
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.in = vi.fn(() => chain);
        chain.limit = vi.fn(() =>
          Promise.resolve({
            data: [{ user_id: "fac-1" }, { user_id: "fac-2" }],
            error: null,
            count: 2,
          }),
        );
        chain.then = (resolve: (v: unknown) => unknown) =>
          Promise.resolve(
            resolve({
              data: [{ user_id: "fac-1" }, { user_id: "fac-2" }],
              error: null,
              count: 2,
            }),
          );
        return chain;
      }
      const chain: Record<string, unknown> = {};
      chain.select = vi.fn(() => chain);
      chain.eq = vi.fn(() => chain);
      chain.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(resolve({ count: 77, error: null }));
      return chain;
    });

    vi.resetModules();
    vi.doMock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireAcademicAdmin: async () => ({
        user: { id: "admin-1", institution_id: "inst-1", status: "ACTIVE" },
        roles: ["MODULE_ADMIN"],
        moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
        activeCampusIds: ["campus-alu"],
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        rpc: mockRpc,
        from: mockFrom,
      }),
    }));
    vi.doMock("@/server/services/academic-masters/hierarchy", () => ({
      resolveInstitutionId: (inst: string) => inst,
    }));
    vi.doMock("@/server/services/campuses/access", () => ({
      loadSuperAdminCampusView: async () => null,
      resolveActorCampusIdForSession: async () => "campus-alu",
    }));
    vi.doMock("@/server/services/people/campus-scoped-counts", () => ({
      countCampusStudentsDetailedCached: async () => ({ total: 1800, complete: true, source: "test" }),
    }));
    vi.doMock("@/lib/logger/logger", () => ({
      logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    }));

    const { getSuperAdminDashboardOverview } = await import(
      "@/server/services/dashboard/super-admin-dashboard"
    );

    // 1. Happy path uses campus_dashboard_overview_counts RPC directly
    mockRpc.mockResolvedValueOnce({
      data: { activeStudents: 1800, activeFaculty: 18, activeEnrolments: 1795 },
      error: null,
    });
    const rpcResult = await getSuperAdminDashboardOverview(undefined, { debugTiming: true });
    expect(mockRpc).toHaveBeenCalledWith("campus_dashboard_overview_counts", {
      p_campus_id: "campus-alu",
    });
    expect(rpcResult).toMatchObject({
      activeStudents: 1800,
      activeStudentsCountIncomplete: false,
      activeFaculty: 18,
      activeEnrolments: 1795,
      campusId: "campus-alu",
    });
    expect(rpcResult.timings?.overviewRpcMs).toBeGreaterThanOrEqual(0);
    expect(mockFrom).not.toHaveBeenCalled();

    // 2. Fallback path when RPC is missing (non-transient) — light direct counts.
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42883", message: "function does not exist" },
    });
    const fallbackResult = await getSuperAdminDashboardOverview();
    expect(fallbackResult).toMatchObject({
      activeStudents: 1800,
      activeStudentsCountIncomplete: false,
      activeFaculty: 2,
      activeFacultyCountIncomplete: false,
      activeEnrolments: 77,
      activeEnrolmentsCountIncomplete: false,
      campusId: "campus-alu",
    });

    // 3. Transient RPC timeout must NOT stampede into exact-count fallbacks.
    mockFrom.mockClear();
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "57014", message: "canceling statement due to statement timeout" },
    });
    const timeoutResult = await getSuperAdminDashboardOverview(undefined, { debugTiming: true });
    expect(timeoutResult).toMatchObject({
      activeStudentsCountIncomplete: true,
      activeFacultyCountIncomplete: true,
      activeEnrolmentsCountIncomplete: true,
      campusId: "campus-alu",
    });
    expect(mockFrom).not.toHaveBeenCalled();
    expect(timeoutResult.timings?.fallbackSkipped).toBe(1);

    vi.resetModules();
  });
});
