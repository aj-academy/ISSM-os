import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  STAFF_MOOD_PRIVACY_NOTICE,
  STAFF_MOOD_RETENTION_DAYS,
  clampStaffMoodReportFromDate,
  staffMoodCivilToday,
  staffMoodRetentionCutoffDate,
} from "@/lib/wellbeing/mood-checkin";
import { addCivilDays } from "@/lib/timetable/day-of-week";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const RETENTION_MIGRATION =
  "supabase/migrations/20261116130000_staff_mood_checkin_retention_30d.sql";
const ALLOWLIST = "scripts/production-migration-allowlist.txt";
const CLEANUP_ROUTE = "src/app/api/internal/staff-mood-retention-cleanup/route.ts";
const CLEANUP_SERVICE = "src/server/services/wellbeing/mood-retention-cleanup.ts";
const HISTORY_SERVICE = "src/server/services/wellbeing/mood-checkin.ts";
const DIALOG = "src/components/wellbeing/daily-mood-checkin-dialog.tsx";
const FEATURE = "src/lib/wellbeing/staff-mood-feature.ts";

describe("staff mood 30-day retention", () => {
  it("defines a 30-day retention cutoff in the institution timezone", () => {
    expect(STAFF_MOOD_RETENTION_DAYS).toBe(30);
    const today = staffMoodCivilToday("Asia/Kolkata");
    expect(staffMoodRetentionCutoffDate("Asia/Kolkata")).toBe(addCivilDays(today, -30));
    expect(clampStaffMoodReportFromDate("1970-01-01", "Asia/Kolkata")).toBe(
      staffMoodRetentionCutoffDate("Asia/Kolkata"),
    );
    expect(clampStaffMoodReportFromDate(today, "Asia/Kolkata")).toBe(today);
  });

  it("adds a service-role-only purge RPC scoped to staff_mood_checkins", () => {
    const migration = read(RETENTION_MIGRATION);
    expect(migration).toContain("staff_mood_checkin_purge_expired");
    expect(migration).toContain("security definer");
    expect(migration).toContain("delete from public.staff_mood_checkins");
    expect(migration).toContain("checkin_date < v_cutoff");
    expect(migration).toContain("Asia/Kolkata");
    expect(migration).toContain("grant execute on function public.staff_mood_checkin_purge_expired");
    expect(migration).toContain("to service_role");
    expect(migration).toContain(
      "revoke all on function public.staff_mood_checkin_purge_expired(integer, integer)",
    );
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).not.toMatch(/delete from public\.(users|institutions|leads)/i);
    expect(migration).not.toMatch(/create table public\.admissions_/i);
    expect(migration).not.toMatch(/alter table public\.users/i);
  });

  it("clamps aggregate RPC to the retained 30-day window", () => {
    const migration = read(RETENTION_MIGRATION);
    expect(migration).toContain("v_retained_from := v_today - 30");
    expect(migration).toContain("and c.checkin_date >= v_retained_from");
    expect(migration).toContain("is_super_admin()");
    expect(migration).toContain("current_app_user_institution_id()");
  });

  it("is production-allowlisted after explicit go-live approval", () => {
    expect(read(ALLOWLIST)).toContain("20261116130000_staff_mood_checkin_retention_30d.sql");
  });

  it("secures the cleanup cron behind CRON_SECRET and an explicit enable flag", () => {
    const route = read(CLEANUP_ROUTE);
    const service = read(CLEANUP_SERVICE);
    expect(route).toContain("isCronAuthorized");
    expect(route).toContain("purgeExpiredStaffMoodCheckins");
    expect(service).toContain("ISSM_STAFF_MOOD_RETENTION_CLEANUP_ENABLED");
    expect(service).toContain("RETENTION_CLEANUP_NOT_ENABLED");
    expect(service).toContain("staff_mood_checkin_purge_expired");
    expect(service).toContain("createServiceRoleClient");
    expect(service).not.toMatch(/from\("users"\)\.delete/);
    expect(service).not.toMatch(/from\("institutions"\)\.delete/);
  });

  it("filters staff history and aggregates to the retention window in app code", () => {
    const history = read(HISTORY_SERVICE);
    expect(history).toContain("staffMoodRetentionCutoffDate");
    expect(history).toContain('.gte("checkin_date", retainedFrom)');
    expect(history).toContain("clampStaffMoodReportFromDate");
  });

  it("shows the privacy notice and keeps the feature flag OFF by default", () => {
    expect(STAFF_MOOD_PRIVACY_NOTICE).toMatch(/30 days/i);
    expect(STAFF_MOOD_PRIVACY_NOTICE).toMatch(/optional|voluntary/i);
    expect(STAFF_MOOD_PRIVACY_NOTICE).toMatch(/private to you/i);
    expect(STAFF_MOOD_PRIVACY_NOTICE).toMatch(/aggregated/i);
    expect(read(DIALOG)).toContain("MoodPrivacyNotice");
    expect(read(FEATURE)).toContain("ISSM_STAFF_MOOD_CHECKIN_ENABLED");
    expect(read(".env.example")).toContain("ISSM_STAFF_MOOD_CHECKIN_ENABLED=false");
    expect(read(".env.example")).toContain("ISSM_STAFF_MOOD_RETENTION_CLEANUP_ENABLED=false");
  });
});
