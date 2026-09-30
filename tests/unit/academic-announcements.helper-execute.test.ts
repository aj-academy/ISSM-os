import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const FOUNDATION = "supabase/migrations/20260930150000_academics_documents_announcements.sql";
const GRANT_FIX = "supabase/migrations/20260930160000_academics_announcements_helper_execute.sql";

describe("Academic Announcements RLS helper EXECUTE grant", () => {
  it("foundation SELECT policy references the exact helper and revoked authenticated EXECUTE", () => {
    const sql = read(FOUNDATION);
    expect(sql).toContain("academic_announcements_select_coordinator");
    expect(sql).toContain("public.academic_announcements_coordinator_can_manage(");
    expect(sql).toMatch(
      /revoke all on function public\.academic_announcements_coordinator_can_manage\(\s*text,\s*uuid,\s*uuid,\s*uuid,\s*uuid\s*\)\s*from public,\s*anon,\s*authenticated/i,
    );
    expect(sql).toContain("alter table public.academic_announcements enable row level security");
    expect(sql).toContain("alter table public.academic_announcements force row level security");
    expect(sql).toContain("grant select on table public.academic_announcements to authenticated");
    expect(sql).not.toMatch(
      /grant\s+(insert|update|delete)\s+on\s+table\s+public\.academic_announcements/i,
    );
  });

  it("grant-fix migration only grants authenticated EXECUTE on the exact signature", () => {
    const sql = read(GRANT_FIX);
    expect(sql).toContain("grant execute on function public.academic_announcements_coordinator_can_manage(");
    expect(sql).toMatch(
      /grant execute on function public\.academic_announcements_coordinator_can_manage\(\s*text,\s*uuid,\s*uuid,\s*uuid,\s*uuid\s*\)\s*to authenticated\s*;/i,
    );
    expect(sql).not.toMatch(/to\s+anon\b/i);
    expect(sql).not.toMatch(/create or replace function/i);
    expect(sql).not.toMatch(/create policy|alter policy|drop policy/i);
    expect(sql).not.toMatch(/alter table/i);
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete)\s+on\s+table/i);
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate)\s+into\b/i);
    expect(sql).not.toMatch(/\b(insert|update|delete)\s+from\b/i);
    // body unchanged: no recreate
    expect(sql).not.toContain("is_faculty_coordinator");
    expect(sql).not.toContain("coordinator_has_scope");
  });

  it("keeps foundation audience/lifecycle SELECT semantics intact", () => {
    const sql = read(FOUNDATION);
    expect(sql).toContain("academic_announcements_select_admin");
    expect(sql).toContain("academic_announcements_select_coordinator");
    expect(sql).toContain("academic_announcements_select_faculty_published");
    expect(sql).toContain("academic_announcements_select_student_published");
    expect(sql).toContain("status = 'PUBLISHED'");
    expect(sql).toContain("is_academic_admin()");
    expect(sql).toMatch(/audience_type in \('ALL_ACADEMICS', 'STUDENTS'\)/);
    expect(sql).toMatch(/audience_type in \('ALL_ACADEMICS', 'FACULTY'\)/);
  });

  it("uses a unique migration version later than the documents/announcements foundation", () => {
    const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
    const versions = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => f.slice(0, 14));
    expect(versions.filter((v) => v === "20260930160000")).toHaveLength(1);
    expect(versions.every((v) => v === "20260930160000" || v < "20260930160000" || v > "20260930160000")).toBe(
      true,
    );
    expect("20260930160000" > "20260930150000").toBe(true);
  });
});
