import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase8c = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260915160000_phase08c_module_gateway.sql"),
  "utf8",
);

const older = [
  "supabase/migrations/20260912100000_phase02_foundation.sql",
  "supabase/migrations/20260912160000_academic_masters.sql",
  "supabase/migrations/20260912180000_student_faculty_management.sql",
  "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql",
  "supabase/migrations/20260912210000_coordinator_faculty_selector.sql",
  "supabase/migrations/20260912230000_timetable.sql",
  "supabase/migrations/20260912240000_notification_email_engine.sql",
  "supabase/migrations/20260912250000_atomic_timetable_notifications.sql",
  "supabase/migrations/20260915120000_phase08b_inactive_session_rls.sql",
  "supabase/migrations/20260915130000_phase08b_login_inactive_status.sql",
  "supabase/migrations/20260915140000_phase08b_security_advisor.sql",
];

describe("Phase 8C module gateway migration", () => {
  it("is a new file and does not rewrite older migrations", () => {
    expect(phase8c).toContain("user_module_access");
    expect(phase8c).toContain("Does not modify Phase 2–8B migration files");
    for (const file of older) {
      const sql = readFileSync(path.resolve(process.cwd(), file), "utf8");
      expect(sql).not.toContain("user_module_access");
    }
  });

  it("enables RLS and backfills Academics only", () => {
    expect(phase8c).toContain("alter table public.user_module_access enable row level security");
    expect(phase8c).toContain("alter table public.user_module_access force row level security");
    expect(phase8c).toContain("user_module_access_write_super_admin");
    expect(phase8c).toContain("'ACADEMICS', 'ADMISSIONS', 'PLACEMENTS'");
    expect(phase8c).toContain("select u.institution_id, u.id, 'ACADEMICS', 'ACTIVE'");
    expect(phase8c).not.toContain("select u.institution_id, u.id, 'ADMISSIONS'");
    expect(phase8c).not.toContain("select u.institution_id, u.id, 'PLACEMENTS'");
  });

  it("rewrites legacy academic notification CTAs into /academics", () => {
    expect(phase8c).toContain("notifications_rewrite_academic_cta");
    expect(phase8c).toContain("new.cta_path := '/academics' || new.cta_path");
    expect(phase8c).toContain("disable trigger notifications_protect_immutable_columns");
    expect(phase8c).toContain("enable trigger notifications_protect_immutable_columns");
  });
});
