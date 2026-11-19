import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// Mock auth + DB + audit dependencies cleanly for service-role hardening tests
const mockState = vi.hoisted(() => ({
  actorUserId: "11111111-1111-4111-8111-111111111111",
  institutionId: "6131c818-b55b-4ca1-9c48-0d885c32bc8d",
  actorDataClass: "TEST" as "REAL" | "TEST" | "UNKNOWN",
  actorRoles: ["MODULE_ADMIN"] as string[],
  actorScopeIds: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"],
  ownTestScopeId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  otherTestScopeId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
  realScopeId: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3",
  scopes: [
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", kind: "TEST", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", owner_user_id: "11111111-1111-4111-8111-111111111111" },
    { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", kind: "TEST", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", owner_user_id: "22222222-2222-4222-8222-222222222222" },
    { id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3", kind: "REAL", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", owner_user_id: null },
  ] as Array<Record<string, unknown>>,
  users: [
    { id: "11111111-1111-4111-8111-111111111111", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", data_class: "TEST", full_name: "Actor Test", email: "test1@issm.test", status: "ACTIVE" },
    { id: "22222222-2222-4222-8222-222222222222", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", data_class: "TEST", full_name: "Other Test", email: "test2@issm.test", status: "ACTIVE" },
    { id: "33333333-3333-4333-8333-333333333333", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", data_class: "REAL", full_name: "Genuine College User", email: "real@issm.in", status: "ACTIVE" },
  ] as Array<Record<string, unknown>>,
  vendors: [
    { id: "10000000-0000-4000-8000-000000000001", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", code: "VP-1", name: "Own Test Vendor", status: "ACTIVE", created_at: "2026-11-19T00:00:00Z", updated_at: "2026-11-19T00:00:00Z", scope_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1" },
    { id: "10000000-0000-4000-8000-000000000002", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", code: "VP-2", name: "Other Test Vendor", status: "ACTIVE", created_at: "2026-11-19T00:00:00Z", updated_at: "2026-11-19T00:00:00Z", scope_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2" },
    { id: "10000000-0000-4000-8000-000000000003", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", code: "VP-REAL", name: "College Vendor (Dev Created)", status: "ACTIVE", created_by: "22222222-2222-4222-8222-222222222222", created_at: "2026-11-19T00:00:00Z", updated_at: "2026-11-19T00:00:00Z", scope_id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3" },
    { id: "10000000-0000-4000-8000-000000000004", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", code: "VP-NULL", name: "Legacy College Vendor", status: "ACTIVE", created_at: "2026-11-19T00:00:00Z", updated_at: "2026-11-19T00:00:00Z", scope_id: null },
  ] as Array<Record<string, unknown>>,
  drives: [
    { id: "20000000-0000-4000-8000-000000000001", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", jd_source: "PDF", jd_pdf_storage_bucket: "placement-documents", jd_pdf_storage_path: "6131c818-b55b-4ca1-9c48-0d885c32bc8d/drives/20000000-0000-4000-8000-000000000001/jd/jd.pdf", scope_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2" },
    { id: "20000000-0000-4000-8000-000000000002", institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d", jd_source: "PDF", jd_pdf_storage_bucket: "placement-documents", jd_pdf_storage_path: "6131c818-b55b-4ca1-9c48-0d885c32bc8d/drives/20000000-0000-4000-8000-000000000002/jd/jd.pdf", scope_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1" },
  ] as Array<Record<string, unknown>>,
  eligibleDriveIds: [] as string[],
}));

function makeTableQuery(table: string) {
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  let rowLimit: number | null = null;

  const sourceRows = (): Array<Record<string, unknown>> => {
    if (table === "users") {
      return mockState.users.map((u) =>
        u.id === mockState.actorUserId ? { ...u, data_class: mockState.actorDataClass } : u,
      );
    }
    if (table === "data_scopes") return mockState.scopes;
    if (table === "data_scope_memberships") {
      return mockState.actorScopeIds.map((scope_id) => ({
        user_id: mockState.actorUserId,
        scope_id,
      }));
    }
    if (table === "admission_vendors") return mockState.vendors;
    if (table === "placement_drives") return mockState.drives;
    return [];
  };

  const run = () => {
    let rows = sourceRows().filter((r) => filters.every((f) => f(r)));
    if (rowLimit !== null) rows = rows.slice(0, rowLimit);
    return { data: rows, error: null };
  };

  const b: Record<string, unknown> = {
    select() {
      return b;
    },
    eq(col: string, val: unknown) {
      filters.push((r) => r[col] === val);
      return b;
    },
    in(col: string, vals: readonly unknown[]) {
      filters.push((r) => vals.includes(r[col]));
      return b;
    },
    order() {
      return b;
    },
    limit(n: number) {
      rowLimit = n;
      return b;
    },
    maybeSingle() {
      const res = run();
      return Promise.resolve({ data: res.data[0] ?? null, error: null });
    },
    then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
      return Promise.resolve(run()).then(resolve, reject);
    },
  };
  return b;
}

const mockClient = {
  from: (table: string) => makeTableQuery(table),
  storage: {
    from: () => ({
      createSignedUrl: vi.fn(async (p: string) => ({
        data: { signedUrl: `https://qa.example.invalid/signed/${p}` },
        error: null,
      })),
    }),
  },
};

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
  getPublicSupabaseEnv: () => ({ url: "https://qa.supabase.co", anonKey: "anon" }),
}));
vi.mock("@/lib/env/server", () => ({ isServiceRoleConfigured: () => true }));
vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => mockClient }));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => mockClient,
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: vi.fn(async () => {}) }));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsUser: async () => ({
    session: {
      user: { id: mockState.actorUserId, institution_id: mockState.institutionId },
      roles: mockState.actorRoles,
      moduleRoles: [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }],
    },
    membership: { role_code: "ADMISSIONS_ADMIN" },
    canManageLeadOps: true,
  }),
}));
vi.mock("@/server/authz/require-user", () => ({
  requireRole: async () => ({
    user: { id: mockState.actorUserId, institution_id: mockState.institutionId },
    roles: ["STUDENT"],
    moduleRoles: [{ module: "PLACEMENTS", role: "STUDENT" }],
  }),
  requireModuleAdmin: async () => ({
    user: { id: mockState.actorUserId, institution_id: mockState.institutionId },
    roles: ["MODULE_ADMIN"],
    moduleRoles: [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }],
  }),
}));
vi.mock("@/server/services/placement/registrations", () => ({
  listStudentEligibleOpenDrives: async () =>
    mockState.eligibleDriveIds.map((drive_id) => ({ drive_id })),
}));

import {
  getAdmissionVendor,
  listAdmissionVendors,
} from "@/server/services/admissions/vendors";
import { getStudentPlacementJdPdfSignedUrl } from "@/server/services/placement/jd-documents";
import {
  isUserDataClassVisibleToActor,
  loadActorScopeContext,
  resolveActorWriteScopeId,
} from "@/server/identity/service-scope";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("Phase 2 SQL & service-role REAL/TEST isolation hardening", () => {
  beforeEach(() => {
    mockState.actorUserId = "11111111-1111-4111-8111-111111111111";
    mockState.actorDataClass = "TEST";
    mockState.actorScopeIds = [mockState.ownTestScopeId];
    mockState.eligibleDriveIds = [];
  });

  it("closes audit_logs RLS, attendance backfill lock, Storage 12 policies, and all vulnerable SECURITY DEFINER RPCs in SQL", () => {
    const preM8 = read("supabase/migrations/20261119100000_isolation_pre_m8_rls_and_attendance_lock.sql");
    expect(preM8).toContain("audit_log_row_visible");
    expect(preM8).toContain("audit_logs_select_super_admin");
    expect(preM8).toContain("academic_attendance_entries_enforce_lock");
    expect(preM8).toContain("(to_jsonb(new) - 'scope_id') = (to_jsonb(old) - 'scope_id')");
    expect(preM8).toContain("ATTENDANCE_SESSION_LOCKED");
    expect(preM8).toContain("list_faculty_mapping_options()");
    expect(preM8).toContain("list_faculty_mapping_options(p_campus_id uuid)");
    expect(preM8).toContain("list_interview_faculty_candidates()");
    expect(preM8).toContain("search_placement_academic_students(p_query text)");
    expect(preM8).toContain("user_id_data_class_visible");

    const postM8 = read("supabase/migrations/20261119110000_isolation_post_m8_rpc_and_storage_scope.sql");
    for (const helper of [
      "cross_inst_scope_visible_for_gsa",
      "academic_documents_storage_can_access",
      "placement_documents_storage_can_manage",
      "admission_documents_storage_can_access",
      "admission_met_monitoring_storage_can_select",
      "institution_email_attachments_storage_can_access",
    ]) {
      expect(postM8).toContain(helper);
    }
    for (const policy of [
      "admission_documents_storage_select",
      "admission_documents_storage_insert",
      "admission_documents_storage_update",
      "admission_met_monitoring_storage_select",
      "academic_documents_storage_select",
      "academic_documents_storage_insert",
      "academic_documents_storage_update",
      "placement_documents_storage_select",
      "placement_documents_storage_insert",
      "placement_documents_storage_update",
      "institution_email_attachments_storage_select",
      "institution_email_attachments_storage_insert",
    ]) {
      expect(postM8).toContain(policy);
    }
    for (const rpc of [
      "list_placement_academic_student_identities",
      "list_placement_candidate_pool",
      "list_placement_drive_outcome_roster",
      "list_placement_final_selection_pool",
      "list_placement_final_selection_result_identifiers",
      "list_placement_interview_appointment_identifiers",
      "list_placement_joinings_for_drive",
      "list_placement_journey_student_displays",
      "list_placement_offer_identifiers",
      "list_placement_offers_for_drive",
      "list_placement_offers_joining_board",
      "list_placement_student_dataset",
      "search_placement_journey_identity_ids",
      "list_own_placement_drive_cards",
      "list_own_placement_final_selection",
      "list_own_placement_interview_schedule",
      "list_own_placement_joinings",
      "list_own_placement_offers",
      "list_own_placement_opportunities",
      "list_academic_attendance_session_roster",
      "list_student_campus_transfer_history",
      "list_my_faculty_interview_assignments",
      "get_admission_cancellation_context",
      "list_admissions_deleted_lead_date_groups",
      "list_admissions_deleted_leads_for_date_group",
      "list_admissions_deleted_leads_for_deletion_request",
      "get_data_protection_record_governance_indicator",
      "get_data_protection_deletion_request_batch",
      "list_data_protection_deleted_leads",
      "list_data_protection_deletion_request_batches",
      "list_data_protection_deletion_requests",
      "list_data_protection_lead_governance_indicators",
    ]) {
      expect(postM8).toContain(`function public.${rpc}`);
    }
  });

  it("hides REAL, NULL-scope, and other-TEST vendors from TEST admin while preserving dev-created REAL vendors for REAL admin", async () => {
    const testVendors = await listAdmissionVendors();
    expect(testVendors.map((v) => v.code)).toEqual(["VP-1"]);
    await expect(getAdmissionVendor("10000000-0000-4000-8000-000000000002")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(getAdmissionVendor("10000000-0000-4000-8000-000000000003")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    mockState.actorUserId = "33333333-3333-4333-8333-333333333333";
    mockState.actorDataClass = "REAL";
    mockState.actorScopeIds = [mockState.realScopeId];
    const realVendors = await listAdmissionVendors();
    expect(realVendors.map((v) => v.code).sort()).toEqual(["VP-NULL", "VP-REAL"]);
    const devCreatedReal = await getAdmissionVendor("10000000-0000-4000-8000-000000000003");
    expect(devCreatedReal.name).toBe("College Vendor (Dev Created)");
    await expect(getAdmissionVendor("10000000-0000-4000-8000-000000000001")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("blocks student signed-URL download of Placement JD outside actor scope and allows own-scope JD", async () => {
    const foreignDriveId = "20000000-0000-4000-8000-000000000001";
    const ownDriveId = "20000000-0000-4000-8000-000000000002";
    mockState.eligibleDriveIds = [foreignDriveId, ownDriveId];

    await expect(getStudentPlacementJdPdfSignedUrl(foreignDriveId)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const ok = await getStudentPlacementJdPdfSignedUrl(ownDriveId);
    expect(ok.url).toContain(ownDriveId);
  });

  it("resolves default write scopes and rejects cross-class user visibility accurately", async () => {
    expect(await resolveActorWriteScopeId(mockState.actorUserId, mockState.institutionId)).toBe(
      mockState.ownTestScopeId,
    );
    const testCtx = await loadActorScopeContext(mockState.actorUserId);
    expect(
      await isUserDataClassVisibleToActor(testCtx, "33333333-3333-4333-8333-333333333333", undefined, mockState.actorUserId),
    ).toBe(false);
    expect(
      await isUserDataClassVisibleToActor(testCtx, "22222222-2222-4222-8222-222222222222", undefined, mockState.actorUserId),
    ).toBe(true);

    mockState.actorUserId = "33333333-3333-4333-8333-333333333333";
    mockState.actorDataClass = "REAL";
    mockState.actorScopeIds = [mockState.realScopeId];
    expect(await resolveActorWriteScopeId(mockState.actorUserId, mockState.institutionId)).toBe(
      mockState.realScopeId,
    );
    const realCtx = await loadActorScopeContext(mockState.actorUserId);
    expect(
      await isUserDataClassVisibleToActor(realCtx, "11111111-1111-4111-8111-111111111111", undefined, mockState.actorUserId),
    ).toBe(false);
  });
});
