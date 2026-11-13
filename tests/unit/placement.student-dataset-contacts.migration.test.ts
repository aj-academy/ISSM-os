import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function read(relative: string) {
  return readFileSync(path.join(ROOT, relative), "utf8");
}

describe("placement student dataset contacts migration", () => {
  const sql = read(
    "supabase/migrations/20261113120000_placement_student_dataset_contacts.sql",
  );

  it("extends the operator-gated dataset RPC with canonical profile contacts", () => {
    expect(sql).toContain("create or replace function public.list_placement_student_dataset()");
    expect(sql).toContain("security definer");
    expect(sql).toContain("is_placement_operator()");
    expect(sql).toContain("current_app_user_institution_id()");
    expect(sql).toContain("'officialEmail', sp.official_email");
    expect(sql).toContain("'mobile', sp.mobile");
    expect(sql).not.toMatch(/alter table public\.placement_student_/i);
  });
});
