import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyUsersDirectoryQueryToSearchParams,
  parseUsersDirectoryQuery,
  selectUsersDirectoryPage,
  USERS_DIRECTORY_DATA_CLASSES,
} from "@/lib/super-admin/users-directory-page";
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

  it("wires classification badges, filter controls, and RLS-preserving server enrichment in GSA Users", () => {
    const usersUi = read("src/components/super-admin/users-workspace.tsx");
    const usersPage = read("src/app/(protected)/super-admin/users/page.tsx");
    const platformAccess = read("src/server/services/global-admin/platform-access.ts");

    expect(usersUi).toContain("dataClassBadgeMeta");
    expect(usersUi).toContain("Classification");
    expect(usersUi).toContain("dataClassFilter");
    expect(usersUi).toContain("data_class_evidence");
    expect(usersPage).toContain("dataClass: first(params.dataClass)");
    expect(platformAccess).toContain("data_class: DataClass");
    expect(platformAccess).toContain("data_class_evidence: string | null");
    expect(platformAccess).toContain("resolveStoredDataClass");
  });
});
