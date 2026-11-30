import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const INST_B = "bbbbbbbb-0000-4000-8000-000000000002";
const BATCH = "batch-a";
const COUNSELLOR = "user-counsellor";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  receipts: new Map<string, { leadId: string }>(),
  intakeCalls: 0,
  failRows: new Set<number>(),
  duplicateRows: new Set<number>(),
  audit: vi.fn(),
}));

vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.client }));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));
vi.mock("@/server/services/admissions/lead-intake", () => ({
  processAdmissionLeadIntake: vi.fn(async (input: { idempotencyKey: string }) => {
    h.intakeCalls += 1;
    const rowNumber = Number(input.idempotencyKey.split(":").pop());
    if (h.failRows.has(rowNumber)) {
      return { result: "FAILED", reason: "PROGRAMME_NOT_FOUND", retryEligible: false, intakeEventId: null };
    }
    if (h.duplicateRows.has(rowNumber)) {
      return { result: "DUPLICATE", reason: "MOBILE_MATCH", existingLeadId: `existing-${rowNumber}` };
    }
    // Receipt-first intake: the same idempotency key always replays the same lead.
    const prior = h.receipts.get(input.idempotencyKey);
    const leadId = prior?.leadId ?? `lead-${rowNumber}`;
    h.receipts.set(input.idempotencyKey, { leadId });
    return {
      result: "CREATED",
      leadId,
      assignedToUserId: COUNSELLOR,
      assignmentMode: "ROUND_ROBIN",
      replayed: Boolean(prior),
    };
  }),
}));

function seed(validRows: number, batchOverrides: Record<string, unknown> = {}): MemoryDb {
  return {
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
        normalized_payload: {
          firstName: "Lead",
          lastName: String(i + 1),
          mobile: `98000${String(i + 1).padStart(5, "0")}`,
          source: "MANUAL_IMPORT",
        },
      })),
      admission_lead_assignment_events: [],
    },
  };
}

const batch = () => h.client.db.tables.admission_lead_import_batches![0]!;
const rows = () => h.client.db.tables.admission_lead_import_rows!;
const events = () => h.client.db.tables.admission_lead_assignment_events!;

beforeEach(() => {
  h.receipts.clear();
  h.intakeCalls = 0;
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

describe("chunked lead import on the receipt-first intake", () => {
  it("processes large files in chunks with progress, then completes", async () => {
    h.client = createMemorySupabase(seed(250));
    const { processLeadImportChunk, processImportingBatches } = await load();

    const first = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(first).toMatchObject({ status: "IMPORTING", processedInChunk: 100, remaining: 150 });
    expect(batch()).toMatchObject({ status: "IMPORTING", processed_rows: 100, accepted_rows: 100, lease_token: null });

    // Worker drains multiple chunks per tick under the time budget (remaining 150 → done).
    const drained = await processImportingBatches();
    expect(drained).toBeGreaterThanOrEqual(2);
    expect(batch()).toMatchObject({ status: "COMPLETED", accepted_rows: 250, processed_rows: 250, failed_rows: 0 });
    expect(rows().every((r) => r.status === "ACCEPTED")).toBe(true);
    expect(events()).toHaveLength(250);
    expect(h.intakeCalls).toBe(250);
    expect(h.audit).toHaveBeenCalledTimes(1);
    // Terminal batches are not picked up again.
    expect(await processImportingBatches()).toBe(0);
  });

  it("does not run while another worker holds a live lease", async () => {
    h.client = createMemorySupabase(
      seed(10, { lease_token: "other", lease_expires_at: "2999-01-01T00:00:00.000Z" }),
    );
    const { processLeadImportChunk } = await load();
    expect(await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A })).toBeNull();
    expect(h.intakeCalls).toBe(0);
  });

  it("recovers an expired lease after a crash without duplicate leads or assignment events", async () => {
    h.client = createMemorySupabase(seed(5));
    const { processLeadImportChunk } = await load();
    await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A, limit: 3 });
    // Simulate a crash after intake but before row 3 was marked: row back to VALID, lease left behind.
    Object.assign(rows()[2]!, { status: "VALID", created_lead_id: null });
    Object.assign(batch(), { lease_token: "crashed", lease_expires_at: "2000-01-01T00:00:00.000Z" });

    const resumed = await processLeadImportChunk({ batchId: BATCH, institutionId: INST_A });
    expect(resumed?.status).toBe("COMPLETED");
    const leadIds = rows().map((r) => r.created_lead_id);
    expect(new Set(leadIds).size).toBe(5);
    expect(rows()[2]!.created_lead_id).toBe("lead-3");
    const perLead = events().filter((e) => e.lead_id === "lead-3");
    expect(perLead).toHaveLength(1);
    expect(events()).toHaveLength(5);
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
    expect(h.intakeCalls).toBe(0);
  });

  it("uses the deterministic receipt key so replay never creates a second lead", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/server/services/admissions/lead-import-chunks.ts", "utf8");
    expect(source).toContain('provider: "MANUAL_IMPORT"');
    expect(source).toContain("idempotencyKey: `import:${batch.id}:${row.row_number}`");
    expect(source).toContain("batchId: batch.id");
    expect(source).toContain("LEAD_IMPORT_WORKER_TIME_BUDGET_MS");
    expect(source).not.toContain("from(\"admission_leads\").insert");
    // Attribution is owned by the intake engine when batchId is set — no second loop.
    expect(source).not.toContain("attributeImportSource");
  });
});
