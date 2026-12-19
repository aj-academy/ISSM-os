import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const INST_B = "bbbbbbbb-0000-4000-8000-000000000002";
const BATCH = "batch-a";
const COUNSELLOR = "user-counsellor";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  rpcCalls: 0,
  failRows: new Set<number>(),
  duplicateRows: new Set<number>(),
  audit: vi.fn(),
  intake: vi.fn(),
}));

vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.client }));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));
vi.mock("@/server/services/admissions/lead-intake", () => ({
  processAdmissionLeadIntake: h.intake,
}));

function installBulkImportRpc(db: MemoryDb) {
  db.rpc = {
    admissions_bulk_import_stamp_college_fields: () => 0,
    admissions_bulk_import_process_valid_chunk: ({ p_limit }: { p_limit?: number }) => {
      h.rpcCalls += 1;
      const limit = Math.min(Math.max(Number(p_limit ?? 2000), 1), 5000);
      const table = db.tables.admission_lead_import_rows ?? [];
      const pending = table
        .filter((r) => r.status === "VALID")
        .sort((a, b) => Number(a.row_number) - Number(b.row_number))
        .slice(0, limit);

      let accepted = 0;
      let duplicates = 0;
      let failed = 0;

      for (const row of pending) {
        const rowNumber = Number(row.row_number);
        if (h.failRows.has(rowNumber)) {
          row.status = "SKIPPED";
          row.created_lead_id = null;
          failed += 1;
          continue;
        }
        if (h.duplicateRows.has(rowNumber)) {
          row.status = "SKIPPED";
          row.created_lead_id = `existing-${rowNumber}`;
          duplicates += 1;
          continue;
        }
        const leadId = `lead-${rowNumber}`;
        row.status = "ACCEPTED";
        row.created_lead_id = leadId;
        row.assigned_to_user_id = COUNSELLOR;
        db.tables.admission_lead_assignment_events!.push({
          institution_id: INST_A,
          lead_id: leadId,
          event_type: "LEAD_IMPORTED",
          import_batch_id: BATCH,
        });
        accepted += 1;
      }

      const remaining = table.filter((r) => r.status === "VALID").length;
      return {
        processed: pending.length,
        accepted,
        duplicates,
        failed,
        remaining,
      };
    },
  };
}

function seed(validRows: number, batchOverrides: Record<string, unknown> = {}): MemoryDb {
  const db: MemoryDb = {
    tables: {
      admission_lead_import_batches: [
        {
          id: BATCH,
          institution_id: INST_A,
          source_filename: "leads.xlsx",
          status: "IMPORTING",
          total_rows: validRows,
          valid_rows: validRows,
          accepted_rows: 0,
          processed_rows: 0,
          failed_rows: 0,
          confirmed_by: "user-manager",
          lease_token: null,
          lease_expires_at: null,
          last_heartbeat_at: null,
          scope_id: "scope-test-a",
          ...batchOverrides,
        },
      ],
      admission_lead_import_rows: Array.from({ length: validRows }, (_, i) => ({
        id: `row-${i + 1}`,
        batch_id: BATCH,
        institution_id: INST_A,
        row_number: i + 1,
        status: "VALID",
        created_lead_id: null,
        scope_id: "scope-test-a",
        normalized_payload: {
          firstName: "Lead",
          lastName: String(i + 1),
          mobile: `98000${String(i + 1).padStart(5, "0")}`,
          source: "MANUAL_IMPORT",
        },
      })),
      admission_lead_assignment_events: [],
      admission_leads: [],
      data_scopes: [
        {
          id: "scope-test-a",
          institution_id: INST_A,
          kind: "TEST",
        },
      ],
    },
  };
  installBulkImportRpc(db);
  return db;
}

const batch = () => h.client.db.tables.admission_lead_import_batches![0]!;
const rows = () => h.client.db.tables.admission_lead_import_rows!;
const events = () => h.client.db.tables.admission_lead_assignment_events!;

beforeEach(() => {
  h.rpcCalls = 0;
  h.failRows = new Set();
  h.duplicateRows = new Set();
  h.audit.mockReset().mockResolvedValue(undefined);
});

async function load() {
  return import("@/server/services/admissions/lead-import-chunks");
}

describe("leadImportFinalStatus", () => {
  it("maps row outcomes to COMPLETED / PARTIAL / FAILED", async () => {
    const { leadImportFinalStatus } = await load();
    expect(leadImportFinalStatus({ accepted: 5, duplicates: 2, failed: 0 })).toBe("COMPLETED");
    expect(leadImportFinalStatus({ accepted: 0, duplicates: 3, failed: 0 })).toBe("COMPLETED");
    expect(leadImportFinalStatus({ accepted: 4, duplicates: 0, failed: 1 })).toBe("PARTIAL");
    expect(leadImportFinalStatus({ accepted: 0, duplicates: 0, failed: 3 })).toBe("FAILED");
  });
});

describe("chunked lead import on the set-based RPC", () => {
  it("keeps rows retryable during systemic RPC failures across all adaptive rungs", async () => {
    h.client = createMemorySupabase(seed(1));
    const rpcSpy = vi.spyOn(h.client, "rpc").mockResolvedValue({
      data: null,
      error: { code: "57014", message: "statement timeout" },
    } as never);
    const { processLeadImportChunk } = await load();
    await expect(processLeadImportChunk({ batchId: BATCH, institutionId: INST_A })).rejects.toThrow();
    // Stepped down 2000 -> 1000 -> 500 -> 250 before giving up and releasing the lease.
    expect(rpcSpy.mock.calls.map((c) => (c[1] as { p_limit: number }).p_limit)).toEqual([
      2000, 1000, 500, 250,
    ]);
    expect(batch()).toMatchObject({ status: "IMPORTING", lease_token: null });
    expect(h.client.db.tables.admission_lead_import_rows![0].status).toBe("VALID");
    rpcSpy.mockRestore();
    expect((await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A }))?.status)
      .toBe("COMPLETED");
  });

  it("adaptively steps down chunk size 2000 -> 1000 -> 500 -> 250 on 57014 timeout and succeeds without duplicates", async () => {
    h.client = createMemorySupabase(seed(600));
    const origRpc = h.client.rpc.bind(h.client);
    const attemptedLimits: number[] = [];
    vi.spyOn(h.client, "rpc").mockImplementation(async (name, params) => {
      // College stamp RPC has no p_limit; only count the set-based process chunk.
      if (name !== "admissions_bulk_import_process_valid_chunk") {
        return origRpc(name, params);
      }
      const limit = Number((params as { p_limit?: number } | undefined)?.p_limit ?? 2000);
      attemptedLimits.push(limit);
      if (limit > 500) {
        return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } as never;
      }
      return origRpc(name, params);
    });
    const { processLeadImportChunk } = await load();
    const first = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(attemptedLimits).toEqual([2000, 1000, 500]);
    expect(first).toMatchObject({
      status: "IMPORTING",
      processedInChunk: 500,
      remaining: 100,
      effectiveLimit: 500,
    });
    const second = await processLeadImportChunk({
      batchId: BATCH,
      institutionId: INST_A,
      limit: first!.effectiveLimit,
    });
    expect(second).toMatchObject({ status: "COMPLETED", processedInChunk: 100, remaining: 0 });
    expect(new Set(rows().map((r) => r.created_lead_id)).size).toBe(600);
  });

  it("retains Excel provenance on fallback and resumes retryable receipt failures", async () => {
    h.client = createMemorySupabase(seed(1));
    vi.spyOn(h.client, "rpc").mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "routine not found" },
    } as never);
    h.intake.mockReset()
      .mockResolvedValueOnce({ result: "FAILED", reason: "RECEIPT_PERSIST_FAILED", retryEligible: true })
      .mockResolvedValueOnce({ result: "CREATED", leadId: "lead-1", assignedToUserId: null });
    const { processLeadImportChunk } = await load();
    await expect(processLeadImportChunk({ batchId: BATCH, institutionId: INST_A })).rejects.toThrow();
    expect(h.intake.mock.calls[0][0]).toMatchObject({
      importBatchId: BATCH,
      idempotencyKey: "import:batch-a:1",
    });
    expect(h.intake.mock.calls[0][0]).not.toHaveProperty("batchId");
    expect(h.client.db.tables.admission_lead_import_rows![0].status).toBe("VALID");
    expect((await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A }))?.status)
      .toBe("COMPLETED");
    expect(h.intake.mock.calls[1][0].idempotencyKey).toBe("import:batch-a:1");
  });

  it("processes large files in chunks with progress, then completes", async () => {
    h.client = createMemorySupabase(seed(2500));
    const { processLeadImportChunk, processImportingBatches } = await load();

    const first = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(first).toMatchObject({ status: "IMPORTING", processedInChunk: 2000, remaining: 500 });
    expect(batch()).toMatchObject({ status: "IMPORTING", processed_rows: 2000, accepted_rows: 2000, lease_token: null });

    // Worker drains remaining chunks under the time budget (remaining 500 → done).
    const drained = await processImportingBatches();
    expect(drained).toBeGreaterThanOrEqual(1);
    expect(batch()).toMatchObject({ status: "COMPLETED", accepted_rows: 2500, processed_rows: 2500, failed_rows: 0 });
    expect(rows().every((r) => r.status === "ACCEPTED")).toBe(true);
    expect(events()).toHaveLength(2500);
    expect(h.rpcCalls).toBeGreaterThanOrEqual(2);
    expect(h.audit).toHaveBeenCalledTimes(1);
    expect(await processImportingBatches()).toBe(0);
  });

  it("does not run while another worker holds a live lease", async () => {
    h.client = createMemorySupabase(
      seed(10, { lease_token: "other", lease_expires_at: "2999-01-01T00:00:00.000Z" }),
    );
    const { processLeadImportChunk } = await load();
    expect(await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A })).toBeNull();
    expect(h.rpcCalls).toBe(0);
  });

  it("recovers an expired lease after a crash", async () => {
    h.client = createMemorySupabase(seed(5));
    const { processLeadImportChunk } = await load();
    await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A, limit: 3 });
    Object.assign(batch(), { lease_token: "crashed", lease_expires_at: "2000-01-01T00:00:00.000Z" });
  Object.assign(rows()[2]!, { status: "VALID", created_lead_id: null });

    const resumed = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(resumed?.status).toBe("COMPLETED");
    expect(new Set(rows().map((r) => r.created_lead_id)).size).toBe(5);
    expect(rows()[2]!.created_lead_id).toBe("lead-3");
  });

  it("finishes PARTIAL when some rows fail, and duplicates are not failures", async () => {
    h.client = createMemorySupabase(seed(6));
    h.failRows = new Set([2]);
    h.duplicateRows = new Set([4]);
    const { processLeadImportChunk } = await load();
    const result = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(result?.status).toBe("PARTIAL");
    expect(batch()).toMatchObject({ accepted_rows: 4, failed_rows: 1, processed_rows: 6 });
    expect(rows()[1]).toMatchObject({ status: "SKIPPED", created_lead_id: null });
    expect(rows()[3]).toMatchObject({ status: "SKIPPED", created_lead_id: "existing-4" });
    expect(events()).toHaveLength(4);
  });

  it("finishes FAILED when every row fails", async () => {
    h.client = createMemorySupabase(seed(3));
    h.failRows = new Set([1, 2, 3]);
    const { processLeadImportChunk } = await load();
    const result = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(result?.status).toBe("FAILED");
    expect(batch()).toMatchObject({ failure_message: "ALL_ROWS_FAILED", accepted_rows: 0, failed_rows: 3 });
  });

  it("cannot process another institution's batch", async () => {
    h.client = createMemorySupabase(seed(3));
    const { processLeadImportChunk } = await load();
    expect(await processLeadImportChunk({ batchId: BATCH, institutionId: INST_B })).toBeNull();
    expect(h.rpcCalls).toBe(0);
  });

  it("wires deterministic idempotency through the bulk RPC", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/server/services/admissions/lead-import-chunks.ts", "utf8");
    const migration = readFileSync(
      "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql",
      "utf8",
    );
    expect(source).toContain("admissions_bulk_import_process_valid_chunk");
    expect(source).toContain("admissions_bulk_import_stamp_college_fields");
    expect(source).toContain("LEAD_IMPORT_WORKER_TIME_BUDGET_MS");
    expect(source).not.toContain("from(\"admission_leads\").insert");
    expect(migration).toContain("format('import:%s:%s'");
    expect(migration).toContain("'MANUAL_IMPORT'");
  });
});
