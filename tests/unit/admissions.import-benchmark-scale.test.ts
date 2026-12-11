import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  rpcCalls: 0,
  audit: vi.fn(),
}));

vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.client }));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));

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
          scope_id: "scope-test-a",
        },
      ],
      admission_lead_import_rows: Array.from({ length: validRows }, (_, i) => ({
        id: `row-${batchId}-${i + 1}`,
        batch_id: batchId,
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
    rpc: {
      admissions_bulk_import_process_valid_chunk: (args) => {
        h.rpcCalls += 1;
        const limit = Math.min(Math.max(Number(args.p_limit ?? 2000), 1), 5000);
        const rows = (h.client.db.tables.admission_lead_import_rows ?? []).filter(
          (r) =>
            r.batch_id === args.p_batch_id &&
            r.institution_id === args.p_institution_id &&
            r.status === "VALID",
        );
        rows.sort((a, b) => Number(a.row_number) - Number(b.row_number));
        const chunk = rows.slice(0, limit);
        for (const row of chunk) {
          row.status = "ACCEPTED";
          row.created_lead_id = `lead-${row.row_number}`;
        }
        const remaining = rows.length - chunk.length;
        return {
          processed: chunk.length,
          accepted: chunk.length,
          duplicates: 0,
          failed: 0,
          remaining,
        };
      },
    },
  };
}

describe("Lead Import Scalability Benchmarks (100, 500, 1000, 2000 records)", () => {
  beforeEach(() => {
    h.rpcCalls = 0;
    h.audit.mockReset().mockResolvedValue(undefined);
  });

  const benchmarkScales = [100, 500, 1000, 2000];

  for (const rowCount of benchmarkScales) {
    it(`imports ${rowCount} records through set-based chunk RPC`, async () => {
      const batchId = `batch-${rowCount}`;
      h.client = createMemorySupabase(seed(batchId, rowCount));

      const { processLeadImportChunk, LEAD_IMPORT_CHUNK_SIZE } = await import(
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
      expect(h.rpcCalls).toBe(Math.ceil(rowCount / LEAD_IMPORT_CHUNK_SIZE));

      console.log(
        JSON.stringify({
          scale: rowCount,
          durationMs: Math.round(durationMs * 10) / 10,
          chunksProcessed,
          totalProcessedRows,
          rpcCalls: h.rpcCalls,
          heapDeltaMb,
          avgPerRecordMs: Math.round((durationMs / rowCount) * 100) / 100,
        }),
      );
    });
  }
});
