import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20261002180000_placement_student_entry_blockers.sql");
const transition = migration.slice(
  migration.indexOf("function public.transition_placement_drive"),
  migration.indexOf("function public.list_own_placement_opportunities"),
);
const listFn = migration.slice(
  migration.indexOf("function public.list_own_placement_opportunities"),
  migration.indexOf("function public.respond_to_placement_drive"),
);
const respondFn = migration.slice(migration.indexOf("function public.respond_to_placement_drive"));
const restrictedOpen = transition.slice(
  transition.indexOf("application_audience is distinct from 'OPEN'"),
  transition.indexOf("v_before :="),
);

describe("placement student entry blockers", () => {
  it("adds select-only placement reads and does not replace academic write policies", () => {
    for (const table of ["programmes", "batches", "semesters", "sections", "specializations"]) {
      expect(migration).toContain(`create policy ${table}_select_placement_operator`);
      expect(migration).toContain(`on public.${table}`);
    }
    expect(migration).toContain("public.is_placement_operator()");
    expect(migration).toContain("institution_id = public.current_app_user_institution_id()");
    const policies = migration.slice(0, migration.indexOf("alter table public.placement_registrations"));
    expect(policies).not.toContain("for insert");
    expect(policies).not.toContain("for update");
    expect(policies).not.toContain("for delete");
    expect(policies).not.toContain("for all");
    expect(policies).not.toContain("is_student()");
    expect(policies).toContain("for select");
  });

  it("keeps the restricted open prerequisite and skips it for an open audience", () => {
    expect(transition).toContain("if v_drive.application_audience is distinct from 'OPEN' then");
    expect(restrictedOpen).toContain("raise exception 'PLACEMENT_DRIVE_ELIGIBILITY'");
    expect(restrictedOpen).toContain("v_generation.total_evaluated <= 0");
    expect(restrictedOpen).toContain("raise exception 'PLACEMENT_DRIVE_ELIGIBILITY_EMPTY'");
    expect(transition).toContain("registration_deadline > now()");
    expect(transition).toContain("public.is_super_admin() or public.is_placement_operator()");
    expect(transition).toContain("and institution_id = v_inst");
  });

  it("lists an open drive without requiring an eligibility generation", () => {
    expect(listFn).toContain("left join lateral");
    expect(listFn).toContain("d.application_audience = 'OPEN'");
    expect(listFn).toContain("g.rule_version is not null");
    expect(listFn).toContain("s.eligible = true");
    expect(listFn).toContain("placement_candidate_inclusions");
    expect(listFn).toContain("placement_registrations");
    expect(listFn).toContain("d.status = 'OPEN'");
    expect(listFn).toContain("sp.status = 'ACTIVE'");
    expect(listFn).not.toMatch(/\bLOOP\b|\bFOR\s+\w+\s+IN\b|\bEXECUTE\b/);
    expect(listFn.toLowerCase()).not.toContain("insert into");
  });

  it("stores a null generation id for a pure open response", () => {
    expect(migration).toContain("alter column eligibility_generation_id drop not null");
    expect(respondFn).toContain("v_generation_id := null");
    expect(respondFn).toContain("v_generation_id := v_generation.id");
    expect(respondFn).toContain("if v_drive.application_audience is distinct from 'OPEN' then");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_NOT_ELIGIBLE");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_ELIGIBILITY_STALE");
    expect(respondFn).toContain("not public.is_student()");
    expect(respondFn).not.toContain("insert into public.placement_eligibility_generations");
    expect(respondFn).not.toContain("insert into public.placement_eligibility_snapshots");
    expect(respondFn).not.toContain("insert into public.placement_candidate_inclusions");
    expect(respondFn).toContain("insert into public.placement_registrations");
  });
});
