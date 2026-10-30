import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(rel: string) {
  return readFileSync(join(root, rel), "utf8");
}

describe("deleted lead date-group CTE scope fix", () => {
  it("ships a forward migration that keeps CTE aggregation in one statement", () => {
    const sql = read(
      "supabase/migrations/20261101150000_fix_deleted_lead_date_group_cte_scope.sql",
    );
    expect(sql).toContain("list_admissions_deleted_lead_date_groups");
    expect(sql).toContain("list_admissions_deleted_leads_for_date_group");
    expect(sql).toContain("counted as");
    expect(sql).toContain("page_rows as");
    // Must not reintroduce a second statement that selects from a WITH CTE.
    expect(sql).not.toMatch(/select count\(\*\) into v_total from grouped;\s*\n\s*select coalesce/);
    expect(sql).not.toMatch(/select count\(\*\) into v_total from base;\s*\n\s*select coalesce/);
  });
});
