import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyUsersDirectoryQueryToSearchParams,
  parseUsersDirectoryCampusFilter,
  parseUsersDirectoryQuery,
  selectUsersDirectoryPage,
  USERS_DIRECTORY_DATA_CLASSES,
} from "@/lib/super-admin/users-directory-page";
import {
  CAMPUS_ALL_VALUE,
  resolveCampusView,
} from "@/lib/campus/view-context";
import {
  canSubmitModuleAdminInvite,
  INVITE_BOTH_CAMPUSES_VALUE,
  moduleSupportsDualCampusInvite,
  resolveInviteCampus,
  resolveInviteCampusIds,
} from "@/lib/super-admin/invite-module-admin-form";
import {
  dataClassBadgeMeta,
  evaluateAccountClassification,
  planInvitedUserDataClassAlignment,
} from "@/lib/identity/data-class";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Global Super Admin classification display & filtering contracts", () => {
  it("never coerces UNKNOWN or TEST data classes to REAL in GSA badge formatting", () => {
    expect(dataClassBadgeMeta("REAL")).toEqual({ value: "REAL", label: "REAL", tone: "success" });
    expect(dataClassBadgeMeta("TEST")).toEqual({ value: "TEST", label: "TEST", tone: "neutral" });
    expect(dataClassBadgeMeta("UNKNOWN")).toEqual({
      value: "UNKNOWN",
      label: "UNKNOWN",
      tone: "warning",
    });
    expect(dataClassBadgeMeta(null)).toEqual({
      value: "UNKNOWN",
      label: "UNKNOWN",
      tone: "warning",
    });
    expect(dataClassBadgeMeta("")).toEqual({
      value: "UNKNOWN",
      label: "UNKNOWN",
      tone: "warning",
    });
  });

  it("parses, serializes, and filters Users directory by classification without altering default behavior", () => {
    expect(USERS_DIRECTORY_DATA_CLASSES).toEqual(["ALL", "REAL", "TEST", "UNKNOWN"]);
    expect(parseUsersDirectoryQuery({ dataClass: "unknown" }).dataClass).toBe("UNKNOWN");
    expect(parseUsersDirectoryQuery({ dataClass: "bogus" }).dataClass).toBe("ALL");

    const params = applyUsersDirectoryQueryToSearchParams(new URLSearchParams(), {
      dataClass: "UNKNOWN",
      resetPage: true,
    });
    expect(params.get("dataClass")).toBe("UNKNOWN");

    const cleared = applyUsersDirectoryQueryToSearchParams(params, { dataClass: "ALL" });
    expect(cleared.has("dataClass")).toBe(false);

    const sampleRows = [
      {
        id: "10000000-0000-4000-8000-000000000001",
        full_name: "Alice Staff",
        email: "alice@institution.example",
        phone: null,
        status: "ACTIVE",
        institution_id: "inst-1",
        module_access: ["ACADEMICS"],
        platform_roles: [],
        admissions_roles: [],
        module_roles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
        data_class: "REAL",
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        full_name: "Bob Unverified",
        email: "bob@institution.example",
        phone: null,
        status: "ACTIVE",
        institution_id: "inst-1",
        module_access: ["ACADEMICS"],
        platform_roles: ["FACULTY"],
        admissions_roles: [],
        module_roles: [],
        data_class: "UNKNOWN",
      },
    ];
    const onlyUnknown = selectUsersDirectoryPage(sampleRows, { dataClass: "UNKNOWN" });
    expect(onlyUnknown.items.map((r) => r.id)).toEqual(["10000000-0000-4000-8000-000000000002"]);
  });

  it("enforces evidence-based classification and synthetic email rejection guards", () => {
    const blockedSyntheticReal = evaluateAccountClassification({
      proposedClass: "REAL",
      evidence: "ADMIN_VERIFIED",
      email: "qa-fixture@issm.test",
    });
    expect(blockedSyntheticReal.ok).toBe(false);

    const validVerifiedReal = evaluateAccountClassification({
      proposedClass: "REAL",
      evidence: "ADMIN_VERIFIED",
      email: "staff@institution.example",
    });
    expect(validVerifiedReal).toEqual({
      ok: true,
      dataClass: "REAL",
      evidence: "ADMIN_VERIFIED",
    });

    const alignNewReal = planInvitedUserDataClassAlignment({
      actorDataClass: "REAL",
      targetDataClass: "UNKNOWN",
      targetEmail: "new-staff@institution.example",
      newlyProvisioned: true,
      onlyPromoteNewlyProvisioned: true,
    });
    expect(alignNewReal).toMatchObject({
      kind: "classify",
      dataClass: "REAL",
      evidence: "USER_PROVISIONING",
    });

    const rejectTestInviteFromReal = planInvitedUserDataClassAlignment({
      actorDataClass: "REAL",
      targetDataClass: "TEST",
      targetEmail: "test-user@issm.test",
    });
    expect(rejectTestInviteFromReal).toMatchObject({ kind: "reject", code: "FORBIDDEN" });
  });

  it("removes visible classification badges/filter from GSA Users UI, adds Campus filter, and preserves internal RLS/data_class", () => {
    const usersUi = read("src/components/super-admin/users-workspace.tsx");
    const usersPage = read("src/app/(protected)/super-admin/users/page.tsx");
    const platformAccess = read("src/server/services/global-admin/platform-access.ts");

    // Visible classification badges and Classification filter removed from GSA Users UI
    expect(usersUi).not.toContain("dataClassBadgeMeta");
    expect(usersUi).not.toContain('aria-label="Classification"');
    expect(usersUi).not.toContain("dataClassFilter");

    // Campus filter wired with All, Both Campuses, No Campus Assigned, and Clear Filters
    expect(usersUi).toContain('aria-label="Campus"');
    expect(usersUi).toContain('<option value="ALL">All</option>');
    expect(usersUi).toContain("Both Campuses");
    expect(usersUi).toContain("No Campus Assigned");
    expect(usersUi).toContain("Clear Filters");
    expect(usersPage).toContain("campus: first(params.campus)");
    expect(usersPage).toContain("campusFilter:");
    expect(platformAccess).toContain("const campusId: string | null = null;");
    const detailSection = platformAccess.slice(
      platformAccess.indexOf("export async function getPlatformUserDetail"),
      platformAccess.indexOf("export async function revokeModuleAccess"),
    );
    expect(detailSection).not.toContain("selectedOperationalCampusId()");

    // Internal classification & REAL/TEST isolation preserved in server layer
    expect(platformAccess).toContain("data_class: DataClass");
    expect(platformAccess).toContain("data_class_evidence: string | null");
    expect(platformAccess).toContain("resolveStoredDataClass");
  });

  it("enables All option in sidebar CampusSelector ONLY for Global Super Admin", () => {
    const campuses = [
      { id: "11111111-1111-4111-8111-111111111111", code: "ALU", name: "Alagappa", displayOrder: 1, status: "ACTIVE" },
      { id: "22222222-2222-4222-8222-222222222222", code: "MUST", name: "Malaysian", displayOrder: 2, status: "ACTIVE" },
    ];
    const gsaDefault = resolveCampusView({ isGlobalSuperAdmin: true, campuses });
    expect(gsaDefault?.allowAllOption).toBe(true);
    expect(gsaDefault?.selected).toBeNull();

    const gsaResetAll = resolveCampusView({
      isGlobalSuperAdmin: true,
      campuses,
      cookieCampusId: campuses[0].id,
      requestedCampusId: CAMPUS_ALL_VALUE,
    });
    expect(gsaResetAll?.allowAllOption).toBe(true);
    expect(gsaResetAll?.selected).toBeNull();

    const staffView = resolveCampusView({
      isGlobalSuperAdmin: false,
      allowStaffSelector: true,
      campuses,
    });
    expect(staffView?.allowAllOption).toBeFalsy();

    const campusRoute = read("src/app/api/campus-view/route.ts");
    expect(campusRoute).toContain("Only Global Super Admin can view all campuses.");
    expect(campusRoute).toContain("status: 403");
  });

  it("filters Users directory by single campus, Both Campuses, and No Campus Assigned accurately", () => {
    const alu = "11111111-1111-4111-8111-111111111111";
    const must = "22222222-2222-4222-8222-222222222222";
    expect(parseUsersDirectoryCampusFilter("both")).toBe("BOTH");
    expect(parseUsersDirectoryCampusFilter("none")).toBe("NONE");
    expect(parseUsersDirectoryCampusFilter(alu)).toBe(alu);
    expect(parseUsersDirectoryCampusFilter("not-a-uuid")).toBe("ALL");

    const rows = [
      {
        id: "10000000-0000-4000-8000-000000000001",
        full_name: "Alu Only",
        email: "alu@issm.test",
        phone: null,
        status: "ACTIVE",
        institution_id: "inst-1",
        module_access: ["ACADEMICS"],
        platform_roles: ["FACULTY"],
        admissions_roles: [],
        module_roles: [],
        campus_ids: [alu],
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        full_name: "Must Only",
        email: "must@issm.test",
        phone: null,
        status: "ACTIVE",
        institution_id: "inst-1",
        module_access: ["ACADEMICS"],
        platform_roles: ["FACULTY"],
        admissions_roles: [],
        module_roles: [],
        campus_ids: [must],
      },
      {
        id: "10000000-0000-4000-8000-000000000003",
        full_name: "Dual Campus",
        email: "dual@issm.test",
        phone: null,
        status: "ACTIVE",
        institution_id: "inst-1",
        module_access: ["ACADEMICS"],
        platform_roles: [],
        admissions_roles: [],
        module_roles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
        campus_ids: [alu, must],
      },
      {
        id: "10000000-0000-4000-8000-000000000004",
        full_name: "Global Admin",
        email: "gsa@issm.test",
        phone: null,
        status: "ACTIVE",
        institution_id: "inst-1",
        module_access: [],
        platform_roles: ["GLOBAL_SUPER_ADMIN"],
        admissions_roles: [],
        module_roles: [],
        campus_ids: [],
      },
    ];

    expect(selectUsersDirectoryPage(rows, { campus: alu }).items.map((r) => r.full_name)).toEqual([
      "Alu Only",
      "Dual Campus",
    ]);
    expect(selectUsersDirectoryPage(rows, { campus: must }).items.map((r) => r.full_name)).toEqual([
      "Dual Campus",
      "Must Only",
    ]);
    expect(selectUsersDirectoryPage(rows, { campus: "BOTH" }).items.map((r) => r.full_name)).toEqual([
      "Dual Campus",
    ]);
    expect(selectUsersDirectoryPage(rows, { campus: "NONE" }).items.map((r) => r.full_name)).toEqual([
      "Global Admin",
    ]);
  });

  it("supports All Campuses invite (BOTH value) only for dual-campus eligible modules (Academics & Placements)", () => {
    const campuses = [
      { id: "11111111-1111-4111-8111-111111111111" },
      { id: "22222222-2222-4222-8222-222222222222" },
    ];
    expect(moduleSupportsDualCampusInvite("ACADEMICS")).toBe(true);
    expect(moduleSupportsDualCampusInvite("PLACEMENTS")).toBe(true);
    expect(moduleSupportsDualCampusInvite("ADMISSIONS")).toBe(false);

    const inviteUi = read("src/components/super-admin/invite-user-wizard.tsx");
    expect(inviteUi).toContain(">All Campuses</option>");
    expect(inviteUi).toContain("INVITE_BOTH_CAMPUSES_VALUE");
    expect(inviteUi).not.toContain(">Both Campuses</option>");
    // Users directory filter keeps its own Both Campuses label (not the invite form).
    expect(read("src/components/super-admin/users-workspace.tsx")).toContain("Both Campuses");

    const academicsAll = resolveInviteCampus({
      campuses,
      selectedCampusId: INVITE_BOTH_CAMPUSES_VALUE,
      module: "ACADEMICS",
    });
    expect(academicsAll.ok).toBe(true);
    expect(
      resolveInviteCampusIds({
        campuses,
        selectedCampusId: INVITE_BOTH_CAMPUSES_VALUE,
        module: "ACADEMICS",
      }),
    ).toEqual(campuses.map((c) => c.id));

    const admissionsAll = resolveInviteCampus({
      campuses,
      selectedCampusId: INVITE_BOTH_CAMPUSES_VALUE,
      module: "ADMISSIONS",
    });
    expect(admissionsAll.ok).toBe(false);

    expect(
      canSubmitModuleAdminInvite({
        fullName: "Dual Admin",
        email: "dual-admin@issm.test",
        phone: "+919876543210",
        module: "PLACEMENTS",
        campuses,
        selectedCampusId: INVITE_BOTH_CAMPUSES_VALUE,
        pending: false,
      }),
    ).toBe(true);
    expect(
      canSubmitModuleAdminInvite({
        fullName: "Admissions Admin",
        email: "adm-admin@issm.test",
        phone: "+919876543210",
        module: "ADMISSIONS",
        campuses,
        selectedCampusId: INVITE_BOTH_CAMPUSES_VALUE,
        pending: false,
      }),
    ).toBe(false);
  });
});
