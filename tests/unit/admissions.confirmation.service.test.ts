import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/admission-confirmations.ts");
const actions = read("src/server/actions/admissions-confirmations.ts");

describe("admissions confirmation service contracts", () => {
  it("exports confirmation workflow functions", () => {
    expect(service).toContain(
      "export async function getDetailedAdmissionConfirmationReadiness",
    );
    expect(service).toContain("export async function confirmAdmission");
    expect(service).toContain("export async function cancelAdmissionConfirmation");
    expect(service).toContain("export async function getAdmissionConfirmation");
    expect(service).toContain("export async function listAdmissionConfirmations");
    expect(service).toContain("export async function listApplicationConfirmations");
    expect(service).toContain("export async function getApplicationConfirmationPanel");
    expect(service).toContain("export async function getStudentHandoverReadiness");
  });

  it("uses confirm_admission and cancel_admission_confirmation RPCs", () => {
    expect(service).toContain('rpc("confirm_admission"');
    expect(service).toContain('rpc("cancel_admission_confirmation"');
    expect(service).toContain("p_acknowledge_academic_impact");
    expect(service).toContain('rpc("get_admission_cancellation_context"');
    expect(actions).toContain("confirmAdmissionAction");
    expect(actions).toContain("cancelAdmissionConfirmationAction");
  });

  it("exports getAdmissionCancellationContext for post-handover UI", () => {
    expect(service).toContain("export async function getAdmissionCancellationContext");
  });

  it("does not create student profiles from confirmation service", () => {
    expect(service).not.toMatch(/\.from\(["']student_profiles["']\)/);
    expect(service).not.toMatch(/insert into.*student_profiles/i);
    expect(service).toContain("getStudentHandoverReadinessForApplication");
    expect(service).toMatch(/Delegates to Phase 9|student-handover/);
  });

  it("lists confirmations institution-wide without campus filters", () => {
    expect(service).not.toMatch(/listAdmissionConfirmations[\s\S]{0,500}\.eq\("campus_id"/);
    expect(service).not.toMatch(/getAdmissionConfirmation[\s\S]{0,300}\.eq\("campus_id"/);
    expect(service).not.toMatch(/listApplicationConfirmations[\s\S]{0,300}\.eq\("campus_id"/);
  });

  it("filters confirmations by authoritative awarding university including NONE", () => {
    expect(service).toContain('.is("awarding_university_id", null)');
    expect(service).toContain('.eq("awarding_university_id", data.awardingUniversityId)');
    expect(service).toContain("CONFIRMATION_UNIVERSITY_UNSET");
    expect(service).toContain("listReadyApplications");
    expect(service).toContain("awarding_university_id");
    expect(service).toContain("completed_at");
    expect(service).toContain("academic_mapping_summary");
    expect(service).toContain("handover_completed_at");
  });

  it("pages confirmation lists with bounded retrieval instead of a single uncapped select", () => {
    expect(service).toContain("collectBoundedPages");
    expect(service).toContain("CONFIRMATION_LIST_BATCH_SIZE");
    expect(service).toContain(".range(from, to)");
    expect(service).toContain('{ count: "exact", head: true }');
    // Regression: a single uncapped list query must not return as "complete".
    expect(service).not.toMatch(
      /\.from\("admission_confirmations"\)\s*\n\s*\.select\(CONFIRMATION_LIST_SELECT\)\s*\n\s*\.eq\("institution_id", institutionId\)\s*\n\s*\.order\("confirmed_at"[^]*?const \{ data: rows, error \} = await query;/,
    );
  });

  it("keeps confirmation list select free of invalid academic master embeds", () => {
    // semesters has name/sequence_no but no code — selecting code caused PostgREST 42703.
    expect(service).not.toMatch(/semesters!\w*\s*\([^)]*\bcode\b/);
    expect(service).not.toMatch(/batches!\s*academic_batch_id/);
    expect(service).not.toMatch(/semesters!\s*academic_semester_id/);
    expect(service).not.toMatch(/sections!\s*academic_section_id/);
    expect(service).toContain("academic_batch_id, academic_semester_id, academic_section_id");
    expect(service).toContain("completed_at");
    expect(service).toMatch(/function academicMappingSummary/);
    expect(service).toMatch(
      /handover\.academic_batch_id &&\s*handover\.academic_semester_id &&\s*handover\.academic_section_id/,
    );
  });
});
