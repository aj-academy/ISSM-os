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

vi.mock("server-only", () => ({}));

import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";

const collidedPath = join(
  process.cwd(),
  "supabase/migrations/20261208180000_user_campus_multi_membership.sql",
);
const migrationPath = join(
  process.cwd(),
  "supabase/migrations/20261209120000_user_campus_multi_membership.sql",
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
