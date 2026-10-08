import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20261002160000_placement_open_opportunity_audience.sql");
const listFn = migration.slice(
  migration.indexOf("function public.list_own_placement_opportunities"),
  migration.indexOf("function public.respond_to_placement_drive"),
);
const respondFn = migration.slice(migration.indexOf("function public.respond_to_placement_drive"));
const eligibleCheck = listFn.slice(listFn.indexOf("'is_eligible'"), listFn.indexOf(") order by"));
const poolMigration = read("supabase/migrations/20261001120000_placement_candidate_pool.sql");
const addParticipant = poolMigration.slice(
  poolMigration.indexOf("function public.add_placement_drive_participant"),
  poolMigration.indexOf("function public.respond_to_placement_drive"),
);
const opportunities = read("src/components/placement/student-my-drives-workspace.tsx");
const opportunityDetail = read(
  "src/components/placement/student-opportunity-detail-workspace.tsx",
);
const registrations = read("src/components/placement/registration-workspace.tsx");
const journey = read("src/app/(protected)/placements/my-selection-status/page.tsx");
const journeyCard = read("src/components/placement/student-my-selection-status-workspace.tsx");
const form = read("src/components/placement/drive-form.tsx");
const audienceLabels = read("src/types/placement.ts");

describe("placement open opportunity self-application", () => {
  it("adds a restricted-by-default audience without changing drive lifecycle", () => {
    expect(migration).toContain("add column application_audience text not null default 'RESTRICTED'");
    expect(migration).toContain("application_audience in ('RESTRICTED', 'OPEN')");
    expect(migration).not.toContain("create policy");
    expect(migration).not.toContain("total_evaluated");
    expect(migration).not.toContain("function public.add_placement_drive_participant");
    expect(migration).not.toContain("function public.list_placement_candidate_pool");
    expect(migration).not.toContain("function public.include_placement_candidate");
  });

  it("keeps restricted discovery on eligibility or the caller's own inclusion", () => {
    expect(listFn).toContain("d.application_audience = 'OPEN'");
    expect(listFn).toContain("s.eligible = true");
    expect(listFn).toContain("s.rule_version = g.rule_version");
    expect(listFn).toContain("placement_candidate_inclusions");
    expect(listFn).toContain("i.student_id = v_student");
    expect(listFn).toContain("d.status = 'OPEN'");
    expect(listFn).toContain("d.institution_id = v_inst");
    expect(listFn).toContain("sp.status = 'ACTIVE'");
    expect(listFn).toContain("now() <= d.registration_deadline");
  });

  it("reports eligibility only from the current snapshot", () => {
    expect(eligibleCheck).toContain("s.eligible = true");
    expect(eligibleCheck).not.toContain("placement_candidate_inclusions");
    expect(eligibleCheck).not.toContain("application_audience");
    expect(listFn).not.toContain("contact_person");
    expect(listFn).not.toContain("internal_notes");
    expect(listFn.toLowerCase()).not.toContain("insert into");
  });

  it("lets only an authenticated student respond, and only once", () => {
    expect(respondFn).toContain("not public.is_student()");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_NOT_STUDENT");
    expect(respondFn).toContain("v_drive.application_audience is distinct from 'OPEN' and not v_allowed");
    expect(respondFn).toContain("s.eligible = true");
    expect(respondFn).toContain("placement_candidate_inclusions");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_ALREADY_RESPONDED");
    expect(respondFn).toContain("v_drive.status <> 'OPEN'");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_CLOSED");
    expect(respondFn).toContain("and institution_id = v_inst");
    expect(respondFn).toContain("insert into public.placement_registrations");
    expect(respondFn).not.toContain("insert into public.placement_candidate_inclusions");
    expect(respondFn).not.toContain("insert into public.placement_eligibility_snapshots");
    expect(respondFn).toContain("v_generation.id");
  });

  it("keeps staff add-participant inside the candidate pool", () => {
    expect(addParticipant).toContain("PLACEMENT_PARTICIPANT_NOT_CANDIDATE");
    expect(addParticipant).toContain("if not v_in_pool");
    expect(addParticipant).not.toContain("application_audience");
  });

  it("puts Apply on the student opportunity card and Applied only after registration", () => {
    // List cards route to the opportunity detail workspace for Apply confirmation.
    expect(opportunities).toContain("View Opportunity");
    expect(opportunities).toContain("${PLACEMENTS_MY_DRIVES}/${row.drive_id}");
    expect(opportunities).toContain("row.is_eligible");
    expect(opportunities).toContain('row.existing_response === "REGISTERED"');
    expect(opportunities).toContain('label="Applied"');
    expect(opportunities).not.toContain("Self Apply");

    expect(opportunityDetail).toContain('confirmLabel="Apply"');
    expect(opportunityDetail).toContain("respondToPlacementDriveAction");
    expect(opportunityDetail).toContain("REGISTERED");
    expect(opportunityDetail).toContain("NOT_INTERESTED");
    expect(opportunityDetail).toContain('label="Applied"');
    expect(opportunityDetail).not.toContain("Self Apply");

    expect(form).toContain("Application audience");
    expect(form).toContain("PLACEMENT_APPLICATION_AUDIENCE_LABELS");
    expect(audienceLabels).toContain('OPEN: "Open to Students"');
    expect(form).not.toContain("Self Apply");
    expect(registrations).not.toContain("Self Apply");
  });

  it("shows the registered drive on the existing student journey", () => {
    expect(journey).toContain("listOwnPlacementDriveCards");
    expect(journeyCard).toContain('"Applied"');
    expect(journeyCard).not.toContain("Aptitude");
  });
});
