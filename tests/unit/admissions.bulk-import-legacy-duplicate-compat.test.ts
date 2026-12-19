import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isImportDuplicateScopeEligible } from "@/lib/admissions/import-duplicate-scope";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const FOLLOW_UP =
  "supabase/migrations/20261211190000_admissions_bulk_import_legacy_duplicate_compat.sql";
const INSTALLED_PROCESSOR =
  "supabase/migrations/20261211180000_admissions_bulk_import_processor_scope.sql";
const INSTALLED_CAPABILITY =
  "supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql";

describe("bulk import legacy NULL-scope duplicate compatibility", () => {
  const migration = read(FOLLOW_UP);
  const installedProcessor = read(INSTALLED_PROCESSOR);
  const installedCapability = read(INSTALLED_CAPABILITY);
  const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
  const helper = read("src/lib/admissions/import-duplicate-scope.ts");

  it("ships a follow-up migration without rewriting installed QA migrations", () => {
    expect(migration).toContain(
      "create or replace function public.admissions_bulk_import_process_valid_chunk",
    );
    expect(migration).toContain("v_batch_scope_kind");
    expect(migration).toContain("v_batch_scope_kind = 'REAL' and l.scope_id is null");
    expect(migration).toContain("l.scope_id = v_batch_scope");
    expect(installedProcessor).toContain("l.scope_id is not distinct from v_batch_scope");
    expect(installedCapability).not.toContain("v_batch_scope_kind");
    expect(migration).toContain("Does not backfill");
  });

  it("keeps TEST imports exact-scope isolated in SQL", () => {
    // No broad NULL match outside the REAL-kind guard.
    const nullMatchBlocks = migration.match(
      /l\.scope_id is null/g,
    );
    expect(nullMatchBlocks?.length).toBeGreaterThanOrEqual(3);
    expect(migration).toMatch(
      /v_batch_scope_kind = 'REAL' and l\.scope_id is null/,
    );
    expect(migration).not.toMatch(
      /or \(v_batch_scope_kind = 'TEST' and l\.scope_id is null\)/,
    );
    expect(migration).toContain("TEST batches stay exact-scope isolated");
  });

  it("fallback processor uses the same REAL/legacy vs TEST eligibility helper", () => {
    expect(helper).toContain('batchScopeKind === "REAL"');
    expect(helper).toContain("leadScopeId === null");
    expect(chunks).toContain("isImportDuplicateScopeEligible");
    expect(chunks).toContain("findEligibleOpenDuplicateLead");
    expect(chunks).toContain("createScopedImportLeadFallback");
    expect(chunks).toContain("cross-scope lead");
  });

  it("eligibility helper: REAL matches same scope and legacy NULL only", () => {
    const real = "scope-real";
    const test = "scope-test";
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: real,
        batchScopeKind: "REAL",
        leadScopeId: real,
      }),
    ).toBe(true);
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: real,
        batchScopeKind: "REAL",
        leadScopeId: null,
      }),
    ).toBe(true);
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: real,
        batchScopeKind: "REAL",
        leadScopeId: test,
      }),
    ).toBe(false);
  });

  it("eligibility helper: TEST never matches NULL, REAL, or other TEST scopes", () => {
    const testA = "scope-test-a";
    const testB = "scope-test-b";
    const real = "scope-real";
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: testA,
        batchScopeKind: "TEST",
        leadScopeId: testA,
      }),
    ).toBe(true);
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: testA,
        batchScopeKind: "TEST",
        leadScopeId: null,
      }),
    ).toBe(false);
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: testA,
        batchScopeKind: "TEST",
        leadScopeId: real,
      }),
    ).toBe(false);
    expect(
      isImportDuplicateScopeEligible({
        batchScopeId: testA,
        batchScopeKind: "TEST",
        leadScopeId: testB,
      }),
    ).toBe(false);
  });
});
