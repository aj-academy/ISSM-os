import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseCsv } from "@/lib/imports/csv";
import { GET } from "@/app/(protected)/admissions/imports/[batchId]/export/route";
import { deleteLeadImportBatchesAction } from "@/server/actions/admissions-lead-import";
import { deleteLeadImportBatches, getLeadImportBatch } from "@/server/services/admissions/lead-import";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn<typeof fetch>(),
  requireModule: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/authz/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/server/authz/settle-auth-failure", () => ({ settleRouteAuthFailure: vi.fn() }));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/server/services/admissions/lead-assignment", () => ({ assertAssigneeEligible: vi.fn() }));
vi.mock("@/server/services/admissions/communications/staff-communication-overrides", () => ({
  loadStaffCommunicationOverrides: async () => [],
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: () => createClient("https://example.test", "test-key", {
    global: { fetch: mocks.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));

const BATCH = "6b195783-64a2-4150-b7a7-d5e9b9690341";
const FOREIGN = "e78dd666-4305-43c5-aea2-cdc7ee3405f8";
const ACTOR = "f65b2dd9-6154-45d7-a1d5-912f972486fa";
const INSTITUTION = "0290d076-9ba4-4420-9915-ddce3389fc89";

function user(roles: string[] = []) {
  return { user: { id: ACTOR, institution_id: INSTITUTION }, roles, moduleRoles: [] };
}

function deletionForm(ids: string[], reason = "Replaced upload", confirmed = "yes") {
  const form = new FormData();
  for (const id of ids) form.append("batchIds", id);
  form.set("reason", reason);
  form.set("confirmed", confirmed);
  return form;
}

let staffRole: string | null;
let dataRequests: { url: URL; body?: string | null }[];
let handle: (url: URL) => Response;

beforeEach(() => {
  vi.clearAllMocks();
  staffRole = "ADMISSIONS_ADMIN";
  dataRequests = [];
  handle = () => Response.json(null);
  mocks.requireModule.mockResolvedValue(user());
  mocks.fetch.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/admissions_staff_memberships")) {
      return Response.json(staffRole ? [{ institution_id: INSTITUTION, user_id: ACTOR, status: "ACTIVE", role_code: staffRole }] : []);
    }
    if (url.pathname.endsWith("/admission_staff_capability_overrides")) {
      return Response.json(null);
    }
    dataRequests.push({ url, body: init?.body as string | null | undefined });
    return handle(url);
  });
});

describe("admissions import history and exports", () => {
  it.each([999, 1000, 1001, 1200, 20000])("streams all %i rows for each export", async (total) => {
    for (const kind of ["duplicates", "invalid"] as const) {
      dataRequests = [];
      const baseStatus = kind === "duplicates" ? "DUPLICATE" : "INVALID";
      const linkedLead = kind === "duplicates" ? ACTOR : null;
      handle = (url) => {
        if (url.pathname.endsWith("/admission_lead_import_batches")) return Response.json([{ id: BATCH }]);
        const query = url.searchParams;
        expect(query.get("batch_id")).toBe(`eq.${BATCH}`);
        expect(query.get("institution_id")).toBe(`eq.${INSTITUTION}`);
        expect(query.get("or")).toContain(`status.eq.${baseStatus}`);
        expect(query.get("or")).toContain(kind === "duplicates" ? "created_lead_id.not.is.null" : "created_lead_id.is.null");
        expect(query.get("order")).toBe("row_number.asc");
        const offset = Number(query.get("row_number")?.slice(3));
        const limit = Number(query.get("limit"));
        expect(limit).toBe(500);
        return Response.json(Array.from({ length: Math.min(limit, total - offset) }, (_, index) => ({
          row_number: offset + index + 1,
          status: index % 2 === 0 ? baseStatus : "SKIPPED",
          normalized_payload: { firstName: `Row ${offset + index + 1}` },
          existing_lead_id: index % 2 === 0 ? linkedLead : null,
          created_lead_id: index % 2 === 1 ? linkedLead : null,
          validation_reason: "Validation result",
          match_reason: "Existing match",
        })));
      };
      const request = new Request(`https://example.test/admissions/imports/${BATCH}/export?kind=${kind}&page=2&pageSize=50`);
      const response = await GET(request, { params: Promise.resolve({ batchId: BATCH }) });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-disposition")).toContain(`lead-import-${kind}`);
      const rows = parseCsv(await response.text());
      expect(rows).toHaveLength(total);
      expect(rows.map((row) => row.student_name)).toEqual(Array.from({ length: total }, (_, index) => `Row ${index + 1}`));
      expect(rows[1].existing_lead_id).toBe(linkedLead ?? "");
      expect(dataRequests[0].url.searchParams.get("archived_at")).toBe("is.null");
    }
  });

  it("does not start a CSV for an out-of-scope batch", async () => {
    handle = () => Response.json([]);
    const response = await GET(new Request("https://example.test/export?kind=duplicates"), {
      params: Promise.resolve({ batchId: FOREIGN }),
    });
    expect(response.status).toBe(404);
    expect(dataRequests).toHaveLength(1);
  });

  it("requests the server page with the authenticated institution and validated paging", async () => {
    handle = () => Response.json({ page: 5, pageSize: 200, totalPages: 5, counts: { total: 1000 } });
    await expect(getLeadImportBatch(BATCH, { page: "5", pageSize: "200" })).resolves.toMatchObject({ totalPages: 5 });
    expect(JSON.parse(dataRequests[0].body ?? "")).toEqual({
      p_batch_id: BATCH, p_institution_id: INSTITUTION, p_page: 5, p_page_size: 200,
    });
    await getLeadImportBatch(BATCH, { page: "-1", pageSize: ["200", "100"] });
    expect(JSON.parse(dataRequests[1].body ?? "")).toMatchObject({ p_page: 1, p_page_size: 50 });
  });

  it.each(["ADMISSIONS_MANAGER", "COUNSELLOR", "ADMISSIONS_OFFICER"])("rejects direct action and service calls by %s", async (role) => {
    staffRole = role;
    await expect(deleteLeadImportBatchesAction(deletionForm([BATCH]))).resolves.toMatchObject({ ok: false });
    await expect(deleteLeadImportBatches({ batchIds: [BATCH], reason: "Test", confirmed: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(dataRequests).toEqual([]);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it.each(["ADMISSIONS_ADMIN", "GLOBAL_SUPER_ADMIN"])("authorizes %s and refreshes Import History, Lead Desk and Dashboard", async (role) => {
    if (role === "GLOBAL_SUPER_ADMIN") {
      staffRole = null;
      mocks.requireModule.mockResolvedValue(user([role]));
    }
    handle = () => Response.json(2);
    await expect(deleteLeadImportBatchesAction(deletionForm([BATCH, FOREIGN]))).resolves.toMatchObject({ ok: true });
    expect(JSON.parse(dataRequests[0].body ?? "")).toEqual({
      p_batch_ids: [BATCH, FOREIGN], p_reason: "Replaced upload", p_confirmed: true,
    });
    for (const path of ["/admissions/imports", "/admissions/leads", "/admissions/dashboard"]) {
      expect(mocks.revalidatePath).toHaveBeenCalledWith(path);
    }
  });

  it("requires confirmation and a reason before sending a deletion to the database", async () => {
    await expect(deleteLeadImportBatchesAction(deletionForm([BATCH], "  "))).resolves.toMatchObject({ ok: false });
    await expect(deleteLeadImportBatchesAction(deletionForm([BATCH], "Test", "no"))).resolves.toMatchObject({ ok: false });
    expect(dataRequests).toEqual([]);
  });

  it.each(["P0002", "55000"])("surfaces a database rejection (%s) without refreshing history", async (code) => {
    handle = () => Response.json({ code, message: "Rejected by database" }, { status: 400 });
    await expect(deleteLeadImportBatchesAction(deletionForm([BATCH]))).resolves.toMatchObject({ ok: false });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
