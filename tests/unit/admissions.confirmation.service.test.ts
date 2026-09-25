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
});
