import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20261001200000_placement_company_code_allocator.sql");
const service = read("src/server/services/placement/companies.ts");
const form = read("src/components/placement/company-form.tsx");
const original = read("supabase/migrations/20260916104500_placements_companies.sql");

describe("placement company code allocator", () => {
  it("allocates COMP-NNNN from an institution counter without locking institutions", () => {
    expect(migration).toContain("create table public.placement_company_code_counters");
    expect(migration).toContain("on conflict (institution_id) do update");
    expect(migration).toContain("last_allocated + 1");
    expect(migration).toContain("'COMP-' || lpad(allocated::text, 4, '0')");
    expect(migration).toContain("^COMP-([0-9]{1,6})$");
    expect(migration).not.toMatch(/lock table public\.institutions/i);
    expect(migration).not.toMatch(/for update of public\.institutions/i);
    expect(migration).not.toMatch(/count\(\*\)/i);
    expect(migration).toContain("delete from public.placement_company_code_counters");
    expect(migration).toContain("COMP-0001");
    expect(migration).toContain("COMP-0002");
  });

  it("assigns a code only when the insert does not already have one", () => {
    expect(migration).toContain("before insert on public.placement_companies");
    expect(migration).toContain("length(btrim(NEW.company_code)) > 0");
    expect(migration).toContain("return NEW");
    expect(original).toContain("placement_companies_institution_code_uidx");
    expect(original).not.toContain("allocate_placement_company_code");
  });

  it("keeps company code read-only and out of the write payload", () => {
    expect(form).toContain("Company ID");
    expect(form).toContain("defaults?.companyCode");
    expect(form).not.toContain('name="companyCode"');
    expect(form).not.toContain("Company code");
    expect(service).not.toContain("company_code: data.companyCode");
    expect(service).toContain("company_name: data.companyName");
  });
});
