import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261025200000_admissions_assessment_code_counters.sql",
  ),
  "utf8",
);

describe("assessment code allocator migration", () => {
  it("locks a per-institution counter and never scans the highest code", () => {
    expect(migration).toContain("create table public.admission_assessment_code_counters");
    expect(migration).toContain("primary key (institution_id, delivery_mode)");
    expect(migration).toContain("on conflict (institution_id, delivery_mode) do nothing");
    expect(migration).toContain("last_value = last_value + 1");
    expect(migration).toContain("returning last_value into v_next");
    expect(migration).not.toMatch(/max\s*\(\s*code\s*\)/i);
    expect(migration).toContain("institutions");
    expect(migration).toContain("short_name");
    expect(migration).not.toContain("'ISSM'");
  });

  it("keeps the allocator off anonymous and authenticated roles", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain(
      "revoke all on table public.admission_assessment_code_counters from public, anon, authenticated",
    );
    expect(migration).toContain(
      "revoke all on function public.admissions_allocate_assessment_code(uuid, text)",
    );
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).toContain(
      "grant execute on function public.admissions_allocate_assessment_code(uuid, text) to service_role",
    );
    expect(migration).toContain("admissions_assessment_codes_ready");
    expect(migration).toContain(
      "grant execute on function public.admissions_assessment_codes_ready() to service_role",
    );
    expect(migration).not.toMatch(/grant\s+all/i);
    expect(migration).not.toMatch(/to\s+anon/i);
    expect(migration).not.toMatch(/to\s+authenticated/i);
  });
});
