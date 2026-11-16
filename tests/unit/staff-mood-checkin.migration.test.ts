import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION = "supabase/migrations/20261116120000_staff_daily_mood_checkin.sql";
const ALLOWLIST = "scripts/production-migration-allowlist.txt";

const migration = read(MIGRATION);
const allowlist = read(ALLOWLIST);

describe("staff daily mood check-in migration", () => {
  it("creates the private check-in table with one-per-day uniqueness", () => {
    expect(migration).toContain("create table if not exists public.staff_mood_checkins");
    expect(migration).toContain("staff_mood_checkins_one_per_day_uidx");
    expect(migration).toContain("unique (institution_id, user_id, checkin_date)");
    expect(migration).toContain("SUBMITTED");
    expect(migration).toContain("SKIPPED");
  });

  it("enforces mood score bounds and skip/submit score rules", () => {
    expect(migration).toContain("mood_score >= 1 and mood_score <= 5");
    expect(migration).toContain("staff_mood_checkins_status_score_chk");
    expect(migration).toContain("response_status = 'SKIPPED' and mood_score is null");
  });

  it("keeps rows private to the submitting user via RLS", () => {
    expect(migration).toContain("alter table public.staff_mood_checkins enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("staff_mood_checkins_select_own");
    expect(migration).toContain("user_id = public.current_app_user_id()");
    expect(migration).toContain("institution_id = public.current_app_user_institution_id()");
    expect(migration).not.toMatch(
      /create policy[\s\S]*is_super_admin\(\)[\s\S]*on public\.staff_mood_checkins for select/i,
    );
  });

  it("does not grant authenticated update/delete on mood rows", () => {
    expect(migration).toContain(
      "grant select, insert on table public.staff_mood_checkins to authenticated",
    );
    expect(migration).not.toMatch(
      /grant\s+select,\s*insert,\s*update/i,
    );
    expect(migration).not.toContain("for update");
    expect(migration).not.toContain("for delete");
  });

  it("exposes aggregate-only manager RPC without user or comment fields", () => {
    expect(migration).toContain("staff_mood_checkin_institution_summary");
    expect(migration).toContain("security definer");
    expect(migration).toContain("is_super_admin()");
    expect(migration).toContain("submitted_count");
    expect(migration).toContain("avg_mood");
    expect(migration).not.toMatch(
      /returns table \([\s\S]*user_id[\s\S]*\)[\s\S]*staff_mood_checkin_institution_summary/i,
    );
    expect(migration).not.toMatch(
      /returns table \([\s\S]*comment[\s\S]*\)[\s\S]*staff_mood_checkin_institution_summary/i,
    );
  });

  it("requires authenticated super-admin caller and scopes aggregates to caller institution", () => {
    expect(migration).toContain("if auth.uid() is null or not public.is_super_admin() then");
    expect(migration).toContain("v_institution := public.current_app_user_institution_id()");
    expect(migration).toContain("where c.institution_id = v_institution");
    expect(migration).toContain(
      "grant execute on function public.staff_mood_checkin_institution_summary(date, date)",
    );
    expect(migration).toContain(
      "revoke all on function public.staff_mood_checkin_institution_summary(date, date)",
    );
  });

  it("is production-allowlisted after explicit go-live approval", () => {
    expect(allowlist).toContain("20261116120000_staff_daily_mood_checkin.sql");
    expect(migration).toMatch(/Do NOT apply to Production without explicit approval/i);
  });

  it("is additive and does not alter auth users or other module tables", () => {
    expect(migration).toContain("create table if not exists public.staff_mood_checkins");
    expect(migration).not.toMatch(/alter table public\.users/i);
    expect(migration).not.toMatch(/drop table/i);
    expect(migration).not.toMatch(/truncate /i);
    expect(migration).not.toMatch(/admissions_/i);
    expect(migration).not.toMatch(/whatsapp/i);
    expect(migration).not.toMatch(/email\.events/i);
  });
});
