import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions_crm_add_note updated_at migration", () => {
  const sql = read(
    "supabase/migrations/20261215120000_admissions_crm_add_note_touch_updated_at.sql",
  );

  it("is additive recreate of admissions_crm_add_note with updated_at touch", () => {
    expect(sql).toContain("create or replace function public.admissions_crm_add_note");
    expect(sql).toContain("security definer");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toMatch(/update public\.admission_leads[\s\S]*updated_at = now\(\)/);
    expect(sql).toContain("grant execute on function public.admissions_crm_add_note(uuid, text, text) to authenticated");
    expect(sql).toContain("revoke all on function public.admissions_crm_add_note(uuid, text, text) from public, anon");
  });

  it("scopes idempotent NOTE_ADDED replay to the requested lead_id", () => {
    expect(sql).toContain("and lead_id = p_lead_id");
    expect(sql).toContain(
      "ADMISSIONS_CONFLICT: client_request_id already used for another lead",
    );
  });
});
