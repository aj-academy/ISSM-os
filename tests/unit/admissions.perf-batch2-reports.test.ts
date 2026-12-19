import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Batch 2: Admissions Reports performance & zero silent truncation", () => {
  const reporting = read("src/server/services/admissions/reporting/index.ts");

  it("removes silent 2,000-row truncation on Counsellor Performance report", () => {
    const start = reporting.indexOf("export async function getCounsellorPerformanceReport");
    const end = reporting.indexOf("export async function getSourcePerformanceReport");
    const counsellorFn = reporting.slice(start, end);
    expect(counsellorFn).toContain("paginateAllRows");
    expect(counsellorFn).toContain("chunkInQuery");
    expect(counsellorFn).toContain("loadServiceLeadReadAccess");
    expect(counsellorFn).not.toContain(".limit(MAX_REPORT_ROWS)");
  });

  it("removes nested PostgREST embeds from Lead Report and Programme Performance loops", () => {
    const progStart = reporting.indexOf("export async function getProgrammePerformanceReport");
    const leadStart = reporting.indexOf("export async function getLeadReport");
    const appStart = reporting.indexOf("const APPLICATION_REPORT_SELECT");
    const progFn = reporting.slice(progStart, leadStart);
    const leadFn = reporting.slice(leadStart, appStart);

    expect(progFn).not.toContain("programmes ( code, name )");
    expect(progFn).toContain("loadServiceLeadReadAccess");
    expect(progFn).toContain("chunkInQuery");

    expect(leadFn).toContain("LEAD_REPORT_FLAT_SELECT");
    expect(leadFn).toContain("loadServiceLeadReadAccess");
    expect(leadFn).toContain("applyLeadReadAccess");
    expect(leadFn).toContain("chunkInQuery");
  });

  it("caches reports per institution/actor/role/filters and maps 57014 cleanly", () => {
    expect(reporting).toContain("REPORT_CACHE_TTL_MS");
    expect(reporting).toContain("reportCacheKey");
    expect(reporting).toContain('code === "57014"');
    expect(reporting).toContain("Admissions report slow");
  });
});
