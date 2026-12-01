import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const COUNSELLOR = "user-counsellor";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  receipts: new Map<string, { leadId: string }>(),
  intakeCalls: 0,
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

function seed(batchId: string, validRows: number): MemoryDb {
  return {
    tables: {
      admission_lead_import_batches: [
        {
          id: batchId,
          institution_id: INST_A,
          source_filename: `leads_${validRows}.xlsx`,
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
        },
      ],
      admission_lead_import_rows: Array.from({ length: validRows }, (_, i) => ({
        id: `row-${batchId}-${i + 1}`,
        batch_id: batchId,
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

describe("Lead Import Scalability Benchmarks (100, 500, 1000, 2000 records)", () => {
  beforeEach(() => {
    h.receipts.clear();
    h.intakeCalls = 0;
    h.audit.mockReset().mockResolvedValue(undefined);
  });

  const benchmarkScales = [100, 500, 1000, 2000];

  for (const rowCount of benchmarkScales) {
    it(`imports ${rowCount} records through chunked processing`, async () => {
      const batchId = `batch-${rowCount}`;
      h.client = createMemorySupabase(seed(batchId, rowCount));

      const { processLeadImportChunk } = await import(
        "@/server/services/admissions/lead-import-chunks"
      );

      const memBefore = process.memoryUsage().heapUsed;
      const start = performance.now();

      let remaining = rowCount;
      let chunksProcessed = 0;
      let totalProcessedRows = 0;

      while (remaining > 0) {
        const res = await processLeadImportChunk({
          batchId,
          institutionId: INST_A,
        });
        if (!res) break;
        chunksProcessed += 1;
        totalProcessedRows += res.processedInChunk;
        remaining = res.remaining;
        if (res.status === "COMPLETED" || res.status === "PARTIAL" || res.status === "FAILED") {
          break;
        }
      }

      const durationMs = performance.now() - start;
      const memAfter = process.memoryUsage().heapUsed;
      const heapDeltaMb = Math.round(((memAfter - memBefore) / 1024 / 1024) * 100) / 100;

      const finalBatch = h.client.db.tables.admission_lead_import_batches![0];
      const allRows = h.client.db.tables.admission_lead_import_rows!;

      expect(finalBatch.status).toBe("COMPLETED");
      expect(finalBatch.accepted_rows).toBe(rowCount);
      expect(finalBatch.processed_rows).toBe(rowCount);
      expect(finalBatch.failed_rows).toBe(0);
      expect(allRows.every((r) => r.status === "ACCEPTED")).toBe(true);

      console.log(
        JSON.stringify({
          scale: rowCount,
          durationMs: Math.round(durationMs * 10) / 10,
          chunksProcessed,
          totalProcessedRows,
          intakeCalls: h.intakeCalls,
          heapDeltaMb,
          avgPerRecordMs: Math.round((durationMs / rowCount) * 100) / 100,
        })
      );
    });
  }
});
