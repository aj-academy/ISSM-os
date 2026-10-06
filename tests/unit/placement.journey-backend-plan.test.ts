import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationDir = path.resolve(process.cwd(), "supabase/migrations");
const names = readdirSync(migrationDir).filter((name) => name.endsWith(".sql"));
const openFile = "20261006130000_placement_restricted_open_participation.sql";
const identityFile = "20261006150000_placement_journey_identity.sql";
const operatorFile = "20260918120000_pdemo_placement_operator_rls.sql";
const moduleAdminFile = "20260917180000_phase08f_global_super_admin.sql";
const openSql = readFileSync(path.join(migrationDir, openFile), "utf8");
const identitySql = readFileSync(path.join(migrationDir, identityFile), "utf8");
const operatorSql = readFileSync(path.join(migrationDir, operatorFile), "utf8");
const moduleAdminSql = readFileSync(path.join(migrationDir, moduleAdminFile), "utf8");
const selfApply = readFileSync(
  path.join(migrationDir, "20261002180000_placement_student_entry_blockers.sql"),
  "utf8",
);
const panel = readFileSync(
  path.resolve(process.cwd(), "src/components/placement/drive-students-panel.tsx"),
  "utf8",
);

function slice(sql: string, start: string, end?: string) {
  const from = sql.indexOf(start);
  const to = end ? sql.indexOf(end, from + start.length) : sql.length;
  return sql.slice(from, to === -1 ? sql.length : to);
}

const openTransition = slice(openSql, "function public.transition_placement_drive", "function public.add_placement_drive_participant");
const openParticipant = slice(openSql, "function public.add_placement_drive_participant");
const identityParticipant = slice(
  identitySql,
  "function public.add_placement_drive_participant",
  "function public.respond_to_placement_drive",
);
const identityRespond = slice(
  identitySql,
  "function public.respond_to_placement_drive",
  "function public.list_placement_candidate_pool",
);
const identityAttendance = slice(identitySql, "function public.mark_placement_drive_attendance");

describe("placement backend contract migrations", () => {
  it("keeps the unapplied open and identity migrations and drops the attendance rewrite", () => {
    expect(names.filter((name) => name.startsWith("20261006130000"))).toEqual([openFile]);
    expect(names.some((name) => name.startsWith("20261006140000"))).toBe(false);
    expect(names.filter((name) => name.startsWith("20261006150000"))).toEqual([identityFile]);
    expect(names.some((name) => name.startsWith("20261006120000"))).toBe(false);
    expect(names).toContain("20261005120000_placement_drive_code_allocator.sql");
    expect(openFile < identityFile).toBe(true);
  });

  it("opens a restricted drive from qualification candidates or manual inclusions", () => {
    expect(openTransition).toContain("s.eligible = true");
    expect(openTransition).toContain("placement_candidate_inclusions");
    expect(openTransition).toContain("PLACEMENT_DRIVE_ELIGIBILITY_EMPTY");
    expect(openTransition).toContain("application_audience is distinct from 'OPEN'");
    expect(openTransition).not.toContain("total_evaluated");
    expect(openTransition).not.toContain("insert into public.placement_eligibility");
    expect(openTransition).toContain("current_app_user_institution_id()");
    expect(openTransition).toContain("v_company.status <> 'ACTIVE'");
  });

  it("keeps staff participation on an OPEN drive without the student window", () => {
    expect(openParticipant).toContain("v_drive.status <> 'OPEN'");
    expect(openParticipant).toContain("PLACEMENT_PARTICIPANT_DRIVE_NOT_OPEN");
    expect(openParticipant).toContain("v_generation_id := null");
    expect(openParticipant).toContain("PLACEMENT_PARTICIPANT_DUPLICATE");
    expect(openParticipant).toContain("PLACEMENT_PARTICIPANT_NOT_CANDIDATE");
    expect(openParticipant).not.toContain("PLACEMENT_PARTICIPANT_WINDOW_CLOSED");
    expect(openParticipant).not.toContain("registration_opens_at");
    expect(openSql).not.toContain("function public.respond_to_placement_drive");
  });

  it("keeps the student self-apply registration window", () => {
    expect(selfApply).toContain("PLACEMENT_REGISTRATION_NOT_OPEN");
    expect(selfApply).toContain("PLACEMENT_REGISTRATION_CLOSED");
    expect(identityRespond).toContain("PLACEMENT_REGISTRATION_NOT_OPEN");
    expect(identityRespond).toContain("PLACEMENT_REGISTRATION_CLOSED");
    expect(identityRespond).toContain("application_audience is distinct from 'OPEN'");
    expect(identityRespond).toContain("resolve_placement_journey_identity");
  });

  it("keeps attendance on the applied placement-operator contract while the drive is in progress", () => {
    expect(moduleAdminSql).toContain("fn.sig::text like '%placement%'");
    expect(moduleAdminSql).toContain(
      "replace(src, 'public.is_super_admin()', 'public.is_placements_admin()')",
    );
    expect(operatorSql).toContain("'mark_placement_drive_attendance'");
    expect(operatorSql).toContain(
      "replace(src, 'public.is_placements_admin()', 'public.is_placement_operator()')",
    );
    expect(operatorSql).toContain("public.is_placements_admin()");
    expect(operatorSql).toContain("r.code = 'PLACEMENT_COORDINATOR'");
    expect(operatorSql).toContain("m.code = 'PLACEMENTS'");
    expect(moduleAdminSql).toContain("public.is_global_super_admin()");
    expect(moduleAdminSql).toContain("r.code = 'MODULE_ADMIN'");
    expect(identityAttendance).toContain("public.is_placement_operator()");
    expect(identityAttendance).toContain("v_drive.status <> 'IN_PROGRESS'");
    expect(identityAttendance).toContain("v_registration.status <> 'REGISTERED'");
    expect(identityAttendance).toContain("resolve_placement_journey_identity");
    expect(identityAttendance).toContain("and institution_id = v_inst");
  });

  it("gives academic and owned students one institution-scoped journey identity", () => {
    expect(identitySql).toContain("create table public.placement_student_identities");
    expect(identitySql).toContain("student_profile_id uuid unique");
    expect(identitySql).toContain("PLACEMENT_IDENTITY_CROSS_INSTITUTION");
    expect(identitySql).toContain("PLACEMENT_IDENTITY_DUPLICATE");
    expect(identitySql).toContain("PLACEMENT_IDENTITY_BACKFILL_UNMAPPED");
    expect(identitySql).toContain("PLACEMENT_IDENTITY_BACKFILL_INCOMPLETE");
    expect(identitySql).toContain("attach_placement_identity_profile");
    expect(identitySql).toContain("placement_identity_id");
    expect(identitySql).not.toContain("insert into public.student_profiles");
    expect(identitySql).not.toContain("insert into auth.users");
    expect(identitySql).not.toContain("insert into public.users");
    expect(identityParticipant).toContain("resolve_placement_journey_identity");
    expect(identityParticipant).toContain("PLACEMENT_PARTICIPANT_NOT_CANDIDATE");
  });

  it("retargets the placement journey tables and keeps one roster key", () => {
    for (const table of [
      "placement_eligibility_snapshots",
      "placement_candidate_inclusions",
      "placement_registrations",
      "placement_drive_attendance",
      "placement_assessment_participants",
      "placement_assessment_results",
      "placement_selection_candidates",
      "placement_selection_decisions",
      "placement_interview_appointments",
      "placement_final_selection_results",
      "placement_offers",
      "placement_joinings",
    ]) {
      expect(identitySql).toContain(`${table}_student_identity_fkey`);
      expect(identitySql).toContain(`${table}_identity_guard`);
    }
    expect(identitySql).toContain("'studentId', i.id");
    expect(identitySql).toContain("Academic profile match for an import preview");
    expect(panel).not.toContain("Awaiting Participation");
    expect(panel).toContain("disabled={!canMarkAttendance}");
  });

  it("keeps owned journey rows visible and resolves the student portal through identity", () => {
    const offers = identitySql.slice(
      identitySql.lastIndexOf("create or replace function public.list_placement_offers_for_drive"),
    );
    const joinings = identitySql.slice(
      identitySql.lastIndexOf("create or replace function public.list_placement_joinings_for_drive"),
    );
    const finalPool = identitySql.slice(
      identitySql.lastIndexOf("create or replace function public.list_placement_final_selection_pool"),
    );
    const interviews = identitySql.slice(
      identitySql.lastIndexOf("create or replace function public.list_placement_interview_appointment_identifiers"),
    );
    for (const body of [offers, joinings, finalPool, interviews]) {
      expect(body).toContain("join public.placement_student_identities i");
      expect(body).toContain("left join public.student_profiles sp");
      expect(body).toContain("on sp.id = i.student_profile_id");
      expect(body).toContain("coalesce(sp.full_name, q.full_name, '') as full_name");
    }
    expect(offers).not.toContain("on sp.id = o.student_id");
    expect(joinings).not.toContain("on sp.id = j.student_id");
    expect(identitySql).toContain("function public.placement_current_student_identity_id");
    expect(identitySql).toContain("return public.resolve_placement_journey_identity(v_inst, v_profile)");
    expect(identitySql.match(/v_student := public\.placement_current_student_identity_id\(\)/g)).toHaveLength(9);
    expect(identitySql).toContain("placement_assessments_select_own_student");
    expect(identitySql).toContain("placement_selection_stages_select_own_student");
    expect(identitySql).toContain("placement_interview_sessions_select_own_student");
    const attach = slice(
      identitySql,
      "function public.attach_placement_identity_profile",
      "function public.placement_student_owns_journey_identity",
    );
    expect(attach).toContain("PLACEMENT_IDENTITY_DUPLICATE");
    expect(attach).toContain("set student_profile_id = v_profile.id");
    expect(attach).not.toContain("update public.placement_offers");
    expect(attach).not.toContain("update public.placement_registrations");
    expect(attach).not.toContain("update public.placement_joinings");
  });

  it("resolves assessment results to the placement identity without creating one", () => {
    const lookup = slice(
      identitySql,
      "function public.lookup_placement_journey_identity",
      "function public.resolve_placement_journey_identity",
    );
    const resolve = slice(
      identitySql,
      "function public.resolve_placement_journey_identity",
      "function public.attach_placement_identity_profile",
    );
    const upsert = identitySql.slice(
      identitySql.lastIndexOf("create or replace function public.upsert_placement_assessment_result"),
    );
    expect(lookup).toContain("where i.id = p_ref");
    expect(lookup).toContain("where i.student_profile_id = p_ref");
    expect(lookup).toContain("q.placement_identity_id");
    expect(lookup).toContain("PLACEMENT_IDENTITY_CROSS_INSTITUTION");
    expect(lookup).not.toContain("insert into public.placement_student_identities");
    expect(resolve).toContain("lookup_placement_journey_identity");
    expect(upsert).toContain("v_identity := public.lookup_placement_journey_identity(v_inst, p_student_id)");
    expect(upsert).toContain("p.student_id = v_identity");
    expect(upsert).toContain("r.student_id = v_identity");
    expect(upsert).toContain("v_identity,");
    expect(upsert).toContain("if v_identity is null");
    expect(upsert).toContain("PLACEMENT_ASSESSMENT_PARTICIPANT_NOT_FOUND");
    expect(upsert).toContain("current_app_user_institution_id()");
    expect(upsert).not.toContain("insert into public.placement_student_identities");
    expect(upsert).not.toContain("p.student_id = p_student_id");
    expect(upsert).not.toContain("update public.placement_registrations");
    expect(upsert).not.toContain("update public.placement_offers");
  });
});
