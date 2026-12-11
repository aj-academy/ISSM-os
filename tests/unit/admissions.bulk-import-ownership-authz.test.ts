import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/(protected)/admissions/imports/[batchId]/export/route";
import { getLeadImportBatch, listLeadImportBatches } from "@/server/services/admissions/lead-import";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const mocks = vi.hoisted(() => ({
  fetch: vi.fn<typeof fetch>(),
  requireModule: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/authz/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/server/authz/settle-auth-failure", () => ({ settleRouteAuthFailure: vi.fn() }));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/server/services/admissions/lead-assignment", () => ({ assertAssigneeEligible: vi.fn() }));
vi.mock("@/server/services/admissions/communications/staff-communication-overrides", () => ({
  loadStaffCommunicationOverrides: async () => [],
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: () =>
    createClient("https://example.test", "test-key", {
      global: { fetch: mocks.fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    }),
}));

const ACTOR = "f65b2dd9-6154-45d7-a1d5-912f972486fa";
const INSTITUTION = "0290d076-9ba4-4420-9915-ddce3389fc89";
const OWN_BATCH = "6b195783-64a2-4150-b7a7-d5e9b9690341";
const FOREIGN_BATCH = "e78dd666-4305-43c5-aea2-cdc7ee3405f8";

function user(roles: string[] = []) {
  return { user: { id: ACTOR, institution_id: INSTITUTION }, roles, moduleRoles: [] };
}

const MIGRATION =
  "supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql";

describe("bulk import ownership authorization (migration + service contract)", () => {
  it("migration enforces own-batch RLS, ownership guard, and removes broad reader select", () => {
    const migration = read(MIGRATION);

    expect(migration).toContain("admissions_can_access_import_batch");
    expect(migration).toContain("guard_admission_lead_import_batch_ownership");
    expect(migration).toContain("guard_admission_lead_import_row_assignment");
    expect(migration).toContain("current_user <> 'authenticated'");
    expect(migration).toContain("uploaded_by = (select auth.uid())");
    expect(migration).toContain("assignment_strategy = 'FIXED_STAFF'");
    expect(migration).toContain("fixed_assignee_user_id = (select auth.uid())");
    expect(migration).toContain("new.uploaded_by := v_uid");
    expect(migration).toContain("new.fixed_assignee_user_id := v_uid");
    expect(migration).toContain("new.assigned_to_user_id is distinct from v_uid");
    expect(migration).toContain("admissions_lead_row_visible(v_existing_assignee)");
    expect(migration).not.toContain("is_admissions_leads_reader()");
    expect(migration).toContain("or b.uploaded_by = v_actor");
    expect(migration).toContain("operational_scope_visible(b.scope_id)");
  });

  it("blocks forged created_lead_id and unauthorized ACCEPTED/SKIPPED for authenticated clients", () => {
    const migration = read(MIGRATION);

    expect(migration).toContain("new.created_lead_id is not null");
    expect(migration).toContain("new.created_lead_id is distinct from old.created_lead_id");
    expect(migration).toContain("'VALID', 'DUPLICATE', 'NEEDS_REVIEW', 'INVALID'");
    expect(migration).toContain("old.status = 'NEEDS_REVIEW' and new.status = 'VALID'");
    expect(migration).toContain("new.status in ('ACCEPTED', 'SKIPPED')");
  });

  it("gates parent batch access on operational scope and non-archived state", () => {
    const migration = read(MIGRATION);
    const canAccessStart = migration.indexOf(
      "create or replace function public.admissions_can_access_import_batch",
    );
    const canAccess = migration.slice(canAccessStart, canAccessStart + 900);

    expect(canAccess).toContain("b.archived_at is null");
    expect(canAccess).toContain("public.operational_scope_visible(b.scope_id)");
    expect(canAccess).toContain("b.institution_id = (select public.current_app_user_institution_id())");
    expect(migration).toContain("(select public.operational_scope_visible(scope_id))");
  });

  it("grants narrow service_role select/update for the actual chunk processor path", () => {
    const migration = read(MIGRATION);
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");

    expect(chunks).toContain("createServiceRoleClient");
    expect(chunks).toContain('.from("admission_lead_import_batches")');
    expect(chunks).toContain('.from("admission_lead_import_rows")');
    expect(chunks).toContain('rpc("admissions_bulk_import_process_valid_chunk"');
    expect(chunks).toContain("lease_token");
    expect(migration).toContain(
      "grant select, update on table public.admission_lead_import_batches to service_role;",
    );
    expect(migration).toContain(
      "grant select, update on table public.admission_lead_import_rows to service_role;",
    );
    expect(migration).not.toMatch(
      /grant\s+(all|insert|delete).*admission_lead_import_(batches|rows).*service_role/i,
    );
  });

  it("service forces self-assignment and filters history for scoped importers", () => {
    const service = read("src/server/services/admissions/lead-import.ts");
    expect(service).toContain("forcedSelfAssign");
    expect(service).toContain('assignmentStrategy: forcedSelfAssign ? "FIXED_STAFF"');
    expect(service).toContain('request = request.eq("uploaded_by", ctx.session.user.id)');
    expect(service).toContain('"existing_lead_id"');
    expect(service).not.toMatch(/existing_owner|owner_name|assigned_counsellor|other_counsellor/i);
  });
});

describe("direct import API authorization regression (scoped counsellor importer)", () => {
  let staffRole: string | null;
  let capabilityAllowed: boolean;
  let handle: (url: URL, init?: RequestInit) => Response;

  beforeEach(() => {
    vi.clearAllMocks();
    staffRole = "COUNSELLOR";
    capabilityAllowed = true;
    handle = () => Response.json(null);
    mocks.requireModule.mockResolvedValue(user());
    mocks.fetch.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/admissions_staff_memberships")) {
        return Response.json(
          staffRole
            ? [
                {
                  institution_id: INSTITUTION,
                  user_id: ACTOR,
                  status: "ACTIVE",
                  role_code: staffRole,
                },
              ]
            : [],
        );
      }
      if (url.pathname.endsWith("/admission_staff_capability_overrides")) {
        return Response.json(capabilityAllowed ? { allowed: true } : null);
      }
      return handle(url, init as RequestInit | undefined);
    });
  });

  it("rejects foreign batch page RPC for scoped counsellor importer", async () => {
    handle = (url) => {
      if (url.pathname.includes("rpc/get_admission_lead_import_page")) {
        // DB ownership gate returns null for non-owned batches.
        return Response.json(null);
      }
      return Response.json(null);
    };

    await expect(
      getLeadImportBatch(FOREIGN_BATCH, { page: "1", pageSize: "50" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects foreign batch CSV export for scoped counsellor importer", async () => {
    handle = (url) => {
      if (url.pathname.endsWith("/admission_lead_import_batches")) {
        // RLS returns no row for foreign uploaded_by.
        return Response.json([]);
      }
      return Response.json([]);
    };

    const response = await GET(
      new Request(`https://example.test/admissions/imports/${FOREIGN_BATCH}/export?kind=duplicates`),
      { params: Promise.resolve({ batchId: FOREIGN_BATCH }) },
    );
    expect(response.status).toBe(404);
  });

  it("denies import page access when counsellor has no bulk_lead_import grant", async () => {
    capabilityAllowed = false;
    handle = () => Response.json({ page: 1 });

    await expect(getLeadImportBatch(OWN_BATCH)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("scopes import history list to uploaded_by for non–Lead-Ops importers", async () => {
    handle = (url) => {
      if (url.pathname.endsWith("/admission_lead_import_batches")) {
        expect(url.searchParams.get("uploaded_by")).toBe(`eq.${ACTOR}`);
        return Response.json([{ id: OWN_BATCH, uploaded_by: ACTOR }]);
      }
      return Response.json([]);
    };

    await expect(listLeadImportBatches()).resolves.toEqual([
      expect.objectContaining({ id: OWN_BATCH, uploaded_by: ACTOR }),
    ]);
  });
});
