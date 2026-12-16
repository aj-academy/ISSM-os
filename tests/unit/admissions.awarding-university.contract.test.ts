import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function resolve(file: string) {
  return path.resolve(process.cwd(), file);
}

const migrationMaster =
  "supabase/migrations/20261010120000_admissions_awarding_universities.sql";
const migrationRpcs =
  "supabase/migrations/20261010120100_admissions_awarding_university_rpcs.sql";
const migrationConfirm =
  "supabase/migrations/20261010120200_admissions_awarding_university_confirm_handover.sql";

describe("admissions awarding university contracts", () => {
  it("ships master, mapping, FKs, RLS, and set-university RPC", () => {
    expect(existsSync(resolve(migrationMaster))).toBe(true);
    const sql = read(migrationMaster);
    expect(sql).toContain("admission_awarding_universities");
    expect(sql).toContain("admission_program_offering_universities");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("force row level security");
    expect(sql).toContain("set_admission_application_awarding_university");
    expect(sql).toContain("seat_capacity");
    expect(sql).toMatch(/unique \(admission_program_offering_id, awarding_university_id\)/i);
    expect(sql).toContain("student_academic_enrolments");
    expect(sql).toContain("admission_offering_academic_mappings");
  });

  it("updates create/offer/convert RPCs for university identity", () => {
    expect(existsSync(resolve(migrationRpcs))).toBe(true);
    const sql = read(migrationRpcs);
    expect(sql).toContain("create_admission_application");
    expect(sql).toContain("p_awarding_university_id");
    expect(sql).not.toContain("min(awarding_university_id)");
    expect(sql).toContain("create_admission_offer");
    expect(sql).toContain("issue_admission_offer");
    expect(sql).toContain("snapshot_awarding_university_name");
    expect(sql).toContain("convert_admission_lead");
    expect(sql).toContain("Select an awarding university before creating an offer.");
  });

  it("ships follow-up migration that removes min(uuid) from create_admission_application", () => {
    const fix =
      "supabase/migrations/20261010170000_admissions_fix_create_application_min_uuid.sql";
    expect(existsSync(resolve(fix))).toBe(true);
    const sql = read(fix);
    expect(sql).toContain("create_admission_application");
    expect(sql).not.toContain("min(awarding_university_id)");
    expect(sql).toContain("limit 1");
  });

  it("gates confirm_admission and university-scoped handover mapping", () => {
    expect(existsSync(resolve(migrationConfirm))).toBe(true);
    const sql = read(migrationConfirm);
    expect(sql).toContain("confirm_admission");
    expect(sql).toContain("Select and confirm the awarding university before confirming admission.");
    expect(sql).toContain(
      "The accepted offer does not match the selected awarding university. Reissue the offer before confirming admission.",
    );
    expect(sql).toContain("finalize_admission_student_handover");
    expect(sql).toContain(
      "Academic mapping is not configured for the confirmed awarding university.",
    );
  });

  it("wires services, actions, and UI for awarding university lifecycle", () => {
    const service = read("src/server/services/admissions/awarding-universities.ts");
    const actions = read("src/server/actions/admissions-awarding-universities.ts");
    const apps = read("src/server/services/admissions/applications.ts");
    const mapping = read("src/server/services/admissions/academic-handover-mapping.ts");
    const handover = read("src/server/services/admissions/student-handover.ts");
    const offers = read("src/server/services/admissions/offers.ts");
    const worker = read("src/server/services/admissions/communications/worker.ts");
    const policy = read("src/lib/admissions/domain-event-policy.ts");

    expect(service).toContain("listAwardingUniversities");
    expect(service).toContain("listOfferingUniversities");
    expect(service).toContain("loadAwardingUniversityLookup");
    expect(service).not.toContain("admission_awarding_universities!inner");
    expect(service).toContain("setApplicationAwardingUniversity");
    expect(actions).toContain("setApplicationAwardingUniversityAction");
    expect(apps).toContain("p_awarding_university_id");
    expect(apps).toContain("awarding_university_id");
    expect(mapping).toContain("awardingUniversityId");
    expect(handover).toContain("awarding_university_id");
    expect(offers).toContain("snapshot_awarding_university_name");
    expect(offers).toContain("Awarding University");
    expect(worker).toContain("awarding_university_name");
    expect(policy).toContain("awarding_university_name");
  });

  it("shows awarding university in admissions and academics UI surfaces", () => {
    const detail = read("src/components/admissions/application-detail.tsx");
    const completeModal = read("src/components/admissions/application-complete-modal.tsx");
    const confirm = read("src/components/admissions/application-admission-panel.tsx");
    const workspace = read("src/components/admissions/applications-workspace.tsx");
    const settings = read("src/app/(protected)/admissions/settings/page.tsx");
    const masters = read("src/components/admissions/awarding-universities-setup-panel.tsx");
    const offeringMap = read("src/components/admissions/offering-universities-setup-panel.tsx");
    const academicMap = read("src/components/admissions/academic-handover-mapping-panel.tsx");
    const academics = read("src/components/academic/people-action-modals.tsx");
    const leadCrm = read("src/components/admissions/lead-crm-workspace.tsx");
    const leadDetailPage = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");

    expect(detail).toContain("Awarding University");
    expect(`${detail}\n${completeModal}`).toContain("setApplicationAwardingUniversityAction");
    expect(detail).toContain("awardingUniversityName=");
    expect(detail).toContain("universityChangeBlockedByOffer");
    expect(confirm).toContain(
      "I confirm that the programme and awarding university are correct.",
    );
    expect(workspace).toContain("Awarding University");
    expect(workspace).toContain("awardingUniversityId");
    expect(settings).toContain("AwardingUniversitiesSetupPanel");
    expect(settings).toContain("OfferingUniversitiesSetupPanel");
    expect(masters).toContain("Add awarding university");
    expect(masters).toContain("Save changes");
    expect(masters).toContain("universities.map");
    expect(masters).not.toMatch(/universities\.slice\s*\(/);
    expect(read("src/server/services/admissions/awarding-universities.ts")).not.toMatch(
      /from\("admission_awarding_universities"\)[\s\S]{0,180}\.limit\(/,
    );
    expect(offeringMap).toContain("Seat capacity");
    expect(academicMap).toContain("awardingUniversityId");
    expect(academics).toContain("Awarding University");
    expect(leadCrm).toContain("Awarding University");
    expect(leadCrm).toContain("awardingUniversityId");
    expect(leadCrm).toContain(
      "No awarding university is configured for this programme offering.",
    );
    expect(leadCrm).toContain("setAwardingUniversityId(\"\")");
    expect(leadDetailPage).toContain("listActiveOfferingUniversityOptions");
    expect(leadDetailPage).toContain("offeringUniversities=");
  });

  it("keeps Offer Accepted ≠ Confirmed invariant in confirmation panel copy", () => {
    const panel = read("src/components/admissions/application-admission-panel.tsx");
    expect(panel).toContain("Confirm admission");
    expect(panel).not.toMatch(/Offer accepted means confirmed/i);
  });

  it("documents existing-data audit without executing backfill", () => {
    const audit = read("docs/admissions/awarding-university-existing-data-audit.md");
    expect(audit).toContain("BACKFILL: NOT EXECUTED");
    expect(audit).toContain("SAFE_DETERMINISTIC_BACKFILL");
    expect(audit).toContain("NEEDS_REVIEW");
    expect(audit).toContain("NOT_APPLICABLE");
  });
});
