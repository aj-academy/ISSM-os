import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildLeadDeskSourceFilterOptions,
  formatLeadImportBatchOptions,
} from "@/lib/admissions/lead-filter-options";
import { buildLeadSourceOrFilter } from "@/lib/admissions/lead-source-list-filter";
import { admissionsLeadsListQuerySchema } from "@/lib/validation/admissions";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

describe("Lead Desk Bulk Import Name & Automatic Source filters", () => {
  it("automatically merges active, historical inactive, and newly observed lead sources without duplicates", () => {
    const options = buildLeadDeskSourceFilterOptions({
      catalogueSources: [
        { id: "1", code: "SHIKSHA", name: "Shiksha", category: "PARTNER", is_active: true },
        { id: "2", code: "COLLEGEDUNIA", name: "Collegedunia", category: "PARTNER", is_active: true },
        { id: "3", code: "LEGACY_FAIR_2025", name: "Legacy Fair 2025", category: "EVENT", is_active: false },
        { id: "4", code: "  shiksha ", name: "  SHIKSHA  ", category: "PARTNER", is_active: false },
        { id: "5", code: "WEBSITE", name: "Website", category: "WEBSITE", is_active: true },
      ],
      observedLeadSources: [
        "shiksha",
        "  Shiksha  ",
        "FUTURE_PARTNER_API",
        "MANUAL_IMPORT",
        "MANUAL_ENTRY",
        "ALL",
        "NONE",
        null,
      ],
    });

    const codes = options.map((o) => o.code);
    // Active + historical inactive + newly ingested sources are all present
    expect(codes).toContain("SHIKSHA");
    expect(codes).toContain("COLLEGEDUNIA");
    expect(codes).toContain("LEGACY_FAIR_2025");
    expect(codes).toContain("WEBSITE");
    expect(codes).toContain("FUTURE_PARTNER_API");
    expect(codes).toContain("MANUAL_IMPORT");
    expect(codes).toContain("MANUAL_ENTRY");
    // No duplicate Shiksha entries despite spacing/casing variants
    expect(codes.filter((c) => c === "SHIKSHA")).toHaveLength(1);
    // Sentinel values excluded
    expect(codes).not.toContain("ALL");
    expect(codes).not.toContain("NONE");
    // Newly observed future source gets a clean display label automatically
    expect(options.find((o) => o.code === "FUTURE_PARTNER_API")?.name).toBe("Future Partner Api");
  });

  it("formats bulk import batch options by unique batch ID, disambiguates duplicate names, and never fabricates missing names", () => {
    const options = formatLeadImportBatchOptions(
      [
        {
          id: "11111111-1111-4111-8111-111111111111",
          source_filename: "MBA_Leads_Dec.xlsx",
          uploaded_at: "2026-12-16T10:30:00.000Z",
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          source_filename: "  MBA_Leads_Dec.xlsx ",
          uploaded_at: "2026-12-15T08:00:00.000Z",
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          source_filename: "Chennai_Campus_Batch.csv",
          uploaded_at: "2026-12-14T09:00:00.000Z",
        },
        {
          id: "44444444-4444-4444-8444-444444444444",
          source_filename: "   ",
          uploaded_at: "2026-12-13T09:00:00.000Z",
        },
      ],
      "Asia/Kolkata",
    );

    expect(options).toHaveLength(3);
    expect(options[0].value).toBe("11111111-1111-4111-8111-111111111111");
    expect(options[1].value).toBe("22222222-2222-4222-8222-222222222222");
    expect(options[0].label).not.toBe(options[1].label);
    expect(options[0].label).toContain("MBA_Leads_Dec.xlsx");
    expect(options[1].label).toContain("MBA_Leads_Dec.xlsx");
    expect(options[2].label).toBe("Chennai_Campus_Batch.csv");
  });

  it("parses importBatchId cleanly alongside Source, queue, search, status and date filters", () => {
    const batchId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const parsed = admissionsLeadsListQuerySchema.parse({
      importBatchId: batchId,
      source: "SHIKSHA,FUTURE_PARTNER_API",
      status: "NEW",
      queue: "MY",
      search: "Ananya",
      createdPreset: "LAST_30_DAYS",
    });
    expect(parsed.importBatchId).toBe(batchId);
    expect(parsed.sourceValues).toEqual(["SHIKSHA", "FUTURE_PARTNER_API"]);
    expect(parsed.status).toBe("NEW");
    expect(parsed.queue).toBe("MY");

    expect(admissionsLeadsListQuerySchema.parse({ importBatchId: "ALL" }).importBatchId).toBe("");
    expect(admissionsLeadsListQuerySchema.parse({ importBatchId: "not-a-uuid" }).importBatchId).toBe("");
  });

  it("handles spaces in observed source codes safely in PostgREST OR filter", () => {
    const filter = buildLeadSourceOrFilter({
      codes: ["WEBSITE", "Custom Portal"],
      sourceIds: [],
      includeUnassigned: false,
    });
    expect(filter).toBe('and(primary_source_id.is.null,source.in.(WEBSITE,"Custom Portal"))');
  });

  it("wires Bulk Import Name searchable dropdown and automatic Source filter with role/scope security", () => {
    const panel = read("src/components/admissions/leads-filter-panel.tsx");
    expect(panel).toContain('label="Bulk Import Name"');
    expect(panel).toContain('placeholder="All Imports"');
    expect(panel).toContain("AdmissionsFilterSearchableSelect");
    expect(panel).toContain("filterSources");

    const workspace = read("src/components/admissions/leads-workspace.tsx");
    expect(workspace).toContain("importBatchId");
    expect(workspace).toContain("importBatches");
    expect(workspace).toContain("filterSources");
    expect(workspace).toContain("Bulk Import:");

    const bootstrap = read("src/app/api/admissions/leads/desk-bootstrap/route.ts");
    expect(bootstrap).toContain("listLeadDeskImportBatchOptions");
    expect(bootstrap).toContain("listLeadDeskSourceFilterOptions");

    const service = read("src/server/services/admissions/leads.ts");
    expect(service).toContain("export async function listLeadDeskImportBatchOptions");
    expect(service).toContain("export async function listLeadDeskSourceFilterOptions");
    expect(service).toContain("resolveImportBatchLeadFilter");
    expect(service).toContain("admission_lead_source_attributions!admission_lead_source_attributions_lead_fkey!inner");
    expect(service).toContain("isCounsellorLeadScoped(ctx)");
  });
});
