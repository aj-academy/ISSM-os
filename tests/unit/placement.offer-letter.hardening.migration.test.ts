import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const proposed = "supabase/migrations/20261012120000_placement_offer_letter_documents_hardening.sql";
const applied = "supabase/migrations/20261010130000_placement_offers_letter_and_drive_roster.sql";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("proposed offer-letter history hardening", () => {
  it("forces RLS, revokes anon, and allows one current letter per offer", () => {
    const sql = read(proposed);
    expect(sql).toContain(
      "alter table public.placement_offer_letter_documents force row level security",
    );
    expect(sql).toContain(
      "revoke all on table public.placement_offer_letter_documents from anon, public",
    );
    expect(sql).toContain("placement_offer_letter_docs_one_current_idx");
    expect(sql).toContain("where is_current");
  });

  it("does not change the bucket, storage policies, or the already applied migration", () => {
    const sql = read(proposed);
    expect(sql).not.toMatch(/storage\.buckets|storage\.objects|allowed_mime_types/i);
    expect(sql).not.toContain("create or replace function");
    const appliedSql = read(applied);
    expect(appliedSql).not.toContain("placement_offer_letter_docs_one_current_idx");
    expect(appliedSql).not.toContain(
      "alter table public.placement_offer_letter_documents force row level security",
    );
  });
});
