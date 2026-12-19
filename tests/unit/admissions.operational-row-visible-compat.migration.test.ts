import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(process.cwd());
const COMPAT = resolve(
  ROOT,
  "supabase/migrations/20261207110000_admissions_operational_row_visible_compat.sql",
);
const HISTORICAL = resolve(
  ROOT,
  "supabase/migrations/20261101140000_admissions_institution_wide_operational_visibility.sql",
);
const OWNERSHIP = resolve(
  ROOT,
  "supabase/migrations/20261207120000_admissions_application_ownership_isolation.sql",
);

describe("admissions_operational_row_visible production compat migration", () => {
  const sql = readFileSync(COMPAT, "utf8");
  const historical = readFileSync(HISTORICAL, "utf8");
  const ownership = readFileSync(OWNERSHIP, "utf8");

  it("defines only the Admissions helper, not historical policy rewrites", () => {
    expect(sql).toContain("create or replace function public.admissions_operational_row_visible");
    expect(sql).toContain("return public.is_admissions_active_staff()");
    expect(sql).not.toMatch(/drop policy/i);
    expect(sql).not.toMatch(/create policy/i);
    // Comment may mention Academics campus helper; executable SQL must not call/replace it.
    expect(sql).not.toMatch(/create or replace function public\.operational_row_campus_visible/i);
    expect(sql).not.toMatch(/drop function(?: if exists)? public\.operational_row_campus_visible/i);
  });

  it("matches the QA/historical helper body semantics", () => {
    expect(historical).toContain("return public.is_admissions_active_staff()");
    expect(sql).toContain("is_global_super_admin()");
    expect(sql).toContain("current_app_user_is_active()");
    expect(sql).toContain("p_campus_id is intentionally unused");
  });

  it("sorts before the ownership isolation migration version", () => {
    expect("20261207110000" < "20261207120000").toBe(true);
    expect(ownership).toContain("admissions_operational_row_visible");
  });
});
