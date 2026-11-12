import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { usersDirectorySortKey } from "@/lib/super-admin/users-directory-page";

const sql = readFileSync(
  "supabase/migrations/20261112190000_users_directory_page_function.sql",
  "utf8",
);

describe("users directory page function", () => {
  it("pages with one exact count, a bounded window, and the shared natural key", () => {
    expect(sql).toContain("security invoker");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("public.is_global_super_admin()");
    expect(sql).toContain("public.current_app_user_institution_id()");
    expect(sql).not.toContain("p_institution_id");
    expect(sql).toContain("with filtered as materialized");
    expect(sql).toContain("count(*)::bigint as total_count");
    expect(sql).toContain("limit v_limit");
    expect(sql).toContain("offset v_offset");
    expect(sql).toContain("filtered.id asc");
    expect(sql).toContain("lpad(v_match[2], 12, '0')");
    expect(sql).toContain("least(100, greatest(coalesce(p_limit, 25), 1))");
    expect(sql).toContain("revoke all on function public.page_operational_users_directory");
    expect(sql).toContain("to authenticated");
    expect(sql).not.toMatch(/grant execute[\s\S]*to anon/i);
    expect(sql).not.toMatch(/grant execute[\s\S]*to public/i);
    expect(usersDirectorySortKey("User 2") < usersDirectorySortKey("User 10")).toBe(true);
  });

  it("filters campus, module, and role with exists instead of a query fan-out", () => {
    expect(sql).toContain("from public.user_campus_access access_row");
    expect(sql).toContain("from public.student_profiles student_row");
    expect(sql).toContain("from public.user_module_access module_row");
    expect(sql).toContain("from public.user_roles user_role");
    expect(sql).toContain("from public.admissions_staff_memberships membership");
    expect(sql).toContain("from public.user_module_roles module_role");
    expect(sql).toContain("escape '\\'");
    expect(sql.match(/exists \(/g)?.length).toBeGreaterThanOrEqual(6);
  });
});
