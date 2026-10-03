import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261002190000_admissions_super_admin_align_module_admin.sql",
);
const phase08f = read("supabase/migrations/20260917180000_phase08f_global_super_admin.sql");

describe("admissions super admin alignment", () => {
  it("restores MODULE_ADMIN eligibility for Team RPCs", () => {
    expect(migration).toContain("create or replace function public.is_admissions_super_admin()");
    expect(migration).toContain("select public.is_admissions_module_admin()");
    expect(phase08f).toContain("select public.is_admissions_module_admin()");
    expect(migration).toContain("grant execute on function public.is_admissions_super_admin()");
  });
});
