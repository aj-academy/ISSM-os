import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261026210000_admissions_assessment_campus_visibility.sql",
  ),
  "utf8",
);

function policyBody(name: string) {
  const match = migration.match(
    new RegExp(`create policy ${name}[\\s\\S]*?(?=\\ndrop policy|\\ncreate |\\n-- |$)`),
  );
  expect(match, name).not.toBeNull();
  return match?.[0] ?? "";
}

describe("assessment campus visibility migration", () => {
  it("reads the parent application without re-entering child RLS", () => {
    expect(migration).toContain("security definer");
    expect(migration).toContain("set search_path = public");
    const applicationHelper = migration.slice(
      migration.indexOf("create or replace function public.admissions_application_visible_to_current_user"),
      migration.indexOf("create or replace function public.admissions_met_attempt_visible_to_current_user"),
    );
    expect(applicationHelper).toContain("from public.admission_applications application");
    expect(applicationHelper).not.toContain("admission_met_attempts");
  });

  it("keeps null-campus and institution checks on the shared helper", () => {
    // Historical assessment migration used operational campus visibility.
    expect(migration).toContain("public.operational_row_campus_visible(application.campus_id)");
    expect(migration).toContain(
      "application.institution_id = public.current_app_user_institution_id()",
    );
    expect(migration).toContain("public.is_admissions_applications_reader()");
    // PR #301 retargets the helper to institution-wide Admissions visibility.
    const followOn = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261101140000_admissions_institution_wide_operational_visibility.sql",
      ),
      "utf8",
    );
    expect(followOn).toMatch(
      /admissions_application_visible_to_current_user[\s\S]*admissions_operational_row_visible\(application\.campus_id\)/,
    );
  });

  it("does not grant the helper to anon or public", () => {
    expect(migration).toContain(
      "revoke all on function public.admissions_application_visible_to_current_user(uuid)",
    );
    expect(migration).toContain("from public, anon");
    expect(migration).not.toMatch(/grant execute on function public\.admissions_application_visible_to_current_user\(uuid\)\s+to (anon|public|service_role)/i);
  });

  it.each([
    "admission_met_attempts_staff_select",
    "admission_met_attempts_staff_write",
    "admission_met_attempt_answers_staff_select",
    "admission_met_monitoring_events_staff_select",
    "admission_met_evaluation_events_staff_select",
    "admission_assessment_attempts_select_reader",
    "admission_assessment_attempts_insert_scheduler",
    "admission_assessment_attempts_update_ops",
    "admission_r1_decisions_select",
    "admission_r1_decisions_insert",
    "admission_r1_decision_events_select",
  ])("%s requires the parent application to be visible", (policy) => {
    const body = policyBody(policy);
    expect(body).toMatch(/admissions_(application|met_attempt)_visible_to_current_user\(/);
    expect(body).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it("preserves the previous role split on MET attempts", () => {
    const select = policyBody("admission_met_attempts_staff_select");
    const write = policyBody("admission_met_attempts_staff_write");
    expect(select).toContain("public.is_admissions_applications_writer()");
    expect(select).toContain("public.is_admissions_lead_ops_manager()");
    expect(write).toContain("public.is_admissions_applications_writer()");
    expect(write).not.toContain("public.is_admissions_lead_ops_manager()");
  });

  it("forces evaluation-event RLS and does not change stored scores", () => {
    expect(migration).toContain(
      "alter table public.admission_met_evaluation_events force row level security",
    );
    expect(migration).not.toMatch(/\b(update|delete)\s+public\.admission_met_attempts\b/i);
    expect(migration).not.toMatch(/\b(update|delete)\s+public\.admission_r1_decisions\b/i);
  });
});
