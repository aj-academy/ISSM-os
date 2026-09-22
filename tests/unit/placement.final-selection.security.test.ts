import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260922120000_placement_final_selection.sql");
const service = read("src/server/services/placement/final-selection.ts");
const authz = read("src/server/authz/placement.ts");
const studentProfilesPolicies = [
  read("supabase/migrations/20260912180000_student_faculty_management.sql"),
  read("supabase/migrations/20260915120000_phase08b_inactive_session_rls.sql"),
  read("supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql"),
].join("\n");

function fn(name: string) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = migration.indexOf("create or replace function public.", start + 10);
  return migration.slice(start, next === -1 ? undefined : next);
}

describe("placement final selection security and integrity contracts", () => {
  it("1-2. one header per drive and one result per drive+student", () => {
    expect(migration).toContain("placement_final_selections_drive_uidx");
    expect(migration).toContain("on public.placement_final_selections (drive_id)");
    expect(migration).toContain("placement_final_selection_results_drive_student_uidx");
    expect(migration).toContain("on public.placement_final_selection_results (drive_id, student_id)");
    expect(migration).not.toContain(
      "unique index placement_final_selection_results_student_uidx",
    );
  });

  it("3-4. canonical student FK and terminal P7 candidate lineage", () => {
    expect(migration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(migration).toContain("placement_final_selection_results_candidate_consistency_fkey");
    const assertPool = fn("placement_final_selection_assert_pool_candidate");
    expect(assertPool).toContain("placement_final_selection_resolve_terminal_stage");
    expect(assertPool).toContain("from public.placement_selection_candidates c");
    expect(assertPool).toContain("c.stage_id = v_stage.id");
    expect(assertPool).toContain("c.student_id = p_student_id");
    expect(assertPool).toContain("decision is distinct from 'PROGRESSED'");
    expect(assertPool).toContain("PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_IN_POOL");
    expect(assertPool).toContain("PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_PROGRESSED");
  });

  it("5-9. rejects arbitrary, non-terminal, wrong-drive, and non-PROGRESSED candidates", () => {
    const resolve = fn("placement_final_selection_resolve_terminal_stage");
    expect(resolve).toContain("s.status <> 'CANCELLED'");
    expect(resolve).toContain("order by s.sequence_no desc");
    expect(resolve).toContain("limit 1");
    const upsert = fn("upsert_placement_final_selection_result");
    expect(upsert).toContain("placement_final_selection_assert_pool_candidate");
    expect(upsert).toContain("v_candidate.stage_id");
    expect(upsert).toContain("v_candidate.id");
    expect(service).not.toContain("p_source_candidate_id");
    expect(service).not.toContain("p_source_stage_id");
  });

  it("10. P8 recommendation never creates a P9 result", () => {
    expect(migration).not.toContain("RECOMMEND_PROGRESS");
    expect(migration).not.toContain("RECOMMEND_NOT_PROGRESS");
    expect(migration).not.toContain("placement_interview_appointments");
    expect(service).not.toContain("recommendation");
  });

  it("11-13. Coordinator draft ops; Coordinator cannot publish; Head can publish", () => {
    const transition = fn("transition_placement_final_selection");
    expect(transition).toContain("placement_final_selection_require_operator");
    expect(transition).toContain(
      "p_next_status = 'PUBLISHED' and not public.is_placements_admin()",
    );
    expect(transition).toContain("PLACEMENT_FINAL_SELECTION_FORBIDDEN_PUBLISH");
    expect(authz).toContain("canPublishPlacementFinalSelection");
    expect(service).toContain("assertCanPublishPlacementFinalSelection");
    expect(fn("create_or_get_placement_final_selection")).toContain(
      "placement_final_selection_require_operator",
    );
    expect(fn("upsert_placement_final_selection_result")).toContain(
      "placement_final_selection_require_operator",
    );
  });

  it("14-15. student and no-placement cannot mutate", () => {
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_final_selection_\w+\s+for (insert|update|delete)/i,
    );
    expect(fn("placement_final_selection_require_operator")).toContain("is_placement_operator()");
    expect(service).toContain("requirePlacementOperator");
    expect(service).not.toMatch(
      /requireRole\(\["STUDENT"\]\)[\s\S]{0,500}supabase\.rpc\("upsert_placement_final_selection/,
    );
  });

  it("16-19. prep gate, publish gate, and 100% disposition required", () => {
    const create = fn("create_or_get_placement_final_selection");
    expect(create).toContain("PLACEMENT_FINAL_SELECTION_PREP_GATE");
    expect(create).toContain("'RESULTS_DRAFT', 'RESULTS_PUBLISHED', 'CLOSED'");
    const transition = fn("transition_placement_final_selection");
    expect(transition).toContain("PLACEMENT_FINAL_SELECTION_TERMINAL_NOT_PUBLISHED");
    expect(transition).toContain("'RESULTS_PUBLISHED', 'CLOSED'");
    expect(transition).toContain("PLACEMENT_FINAL_SELECTION_INCOMPLETE_DISPOSITION");
    expect(transition).toContain("v_result_count <> v_pool_count");
    expect(transition).toContain("v_missing > 0");
    expect(transition).not.toContain("NOT_SELECTED')");
    expect(transition).not.toMatch(/insert into public\.placement_final_selection_results/);
  });

  it("20-24. result statuses and waitlist conversion path", () => {
    expect(migration).toContain("'SELECTED', 'NOT_SELECTED', 'WAITLISTED', 'WITHDRAWN'");
    const correct = fn("correct_placement_final_selection_result");
    expect(correct).toContain("PLACEMENT_FINAL_SELECTION_WAITLIST_CONVERTED");
    expect(correct).toContain("v_before.status = 'WAITLISTED'");
    expect(correct).toContain("p_status in ('SELECTED', 'NOT_SELECTED')");
  });

  it("25-27. post-publication correction Head-only with reason; no hard delete when published", () => {
    const correct = fn("correct_placement_final_selection_result");
    expect(correct).toContain("is_placements_admin()");
    expect(correct).toContain("PLACEMENT_FINAL_SELECTION_FORBIDDEN_CORRECT");
    expect(correct).toContain("PLACEMENT_FINAL_SELECTION_REASON_REQUIRED");
    expect(correct).toContain("correction_reason = v_reason");
    expect(correct).toContain("corrected_at = now()");
    expect(correct).toContain("corrected_by = auth.uid()");
    const del = fn("delete_placement_final_selection_result");
    expect(del).toContain("PLACEMENT_FINAL_SELECTION_DELETE_FORBIDDEN");
    expect(del).toContain("status in ('PUBLISHED', 'CLOSED')");
  });

  it("28-30. CLOSED remains student-visible; student read derives auth.uid; no cross-student", () => {
    expect(migration).toContain(
      "placement_final_selection_results_select_own_published_student",
    );
    expect(migration).toContain("fs.status in ('PUBLISHED', 'CLOSED')");
    const own = fn("list_own_placement_final_selection");
    expect(own).toContain("sp.user_id = auth.uid()");
    expect(own).not.toContain("p_student_id");
    expect(own).toContain("fs.status in ('PUBLISHED', 'CLOSED')");
    expect(own).toContain("r.student_id = v_student");
    expect(own).not.toContain("remarks");
    expect(own).not.toContain("correction_reason");
    expect(service).toContain("list_own_placement_final_selection");
    expect(service).toContain("listStudentOwnPlacementFinalSelection");
    expect(service).not.toMatch(
      /listStudentOwnPlacementFinalSelection[\s\S]{0,800}p_student_id/,
    );
  });

  it("31-33. multi-drive selection allowed; publish does not complete drive; no package/offer", () => {
    expect(migration).toContain("on public.placement_final_selection_results (drive_id, student_id)");
    expect(migration).not.toMatch(/update public\.placement_drives/);
    expect(fn("transition_placement_final_selection")).toContain(
      "Explicitly do NOT mutate placement_drives.status",
    );
    expect(migration).not.toContain("create table public.placement_offers");
    expect(migration).not.toMatch(/\boffered_ctc\b/i);
  });

  it("34-36. no P10 tables; student_profiles RLS unchanged; PGRST lineage FKs present", () => {
    expect(migration).not.toContain("placement_offers");
    expect(migration).not.toContain("offer_letter");
    expect(migration).not.toMatch(/create policy[\s\S]*on public\.student_profiles/i);
    expect(studentProfilesPolicies).not.toContain("is_placement_operator()");
    expect(migration).toContain("placement_final_selection_results_header_drive_institution_fkey");
    expect(migration).toContain("placement_final_selection_results_candidate_consistency_fkey");
    expect(migration).toContain("list_placement_final_selection_result_identifiers");
    expect(service).toContain("list_placement_final_selection_result_identifiers");
    expect(service).not.toContain(
      "student_profiles!placement_final_selection_results_student_id_fkey",
    );
  });

  it("revokes public/anon execute and keeps helper RPCs private", () => {
    expect(migration).toMatch(
      /revoke all on function public\.create_or_get_placement_final_selection[\s\S]*from public, anon/,
    );
    expect(migration).toContain(
      "grant execute on function public.create_or_get_placement_final_selection",
    );
    expect(migration).toContain(
      "revoke all on function public.placement_final_selection_require_operator() from public, anon, authenticated",
    );
  });
});
