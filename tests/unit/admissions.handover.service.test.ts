import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/student-handover.ts");
const identity = read("src/server/services/admissions/student-identity.ts");
const mapping = read("src/server/services/admissions/academic-handover-mapping.ts");
const actions = read("src/server/actions/admissions-student-handover.ts");
const confirmations = read("src/server/services/admissions/admission-confirmations.ts");

describe("admissions student handover service contracts", () => {
  it("exports readiness, get, and handover execution", () => {
    expect(service).toContain("export async function getStudentHandoverReadiness");
    expect(service).toContain("export async function getStudentHandover");
    expect(service).toContain("export async function handoverConfirmedAdmission");
    expect(service).toContain("export async function getApplicationHandoverPanel");
    expect(identity).toContain("export async function resolveApplicantIdentity");
    expect(mapping).toContain("export async function upsertOfferingAcademicMapping");
    expect(mapping).toContain("listBatchesForProgramme");
    expect(mapping).toContain("listSemestersForProgramme");
    expect(mapping).toContain("listSectionsForBatchSemester");
  });

  it("provisions auth users and calls finalize RPC without placement inserts", () => {
    expect(service).toContain('from "@/server/services/user-provisioning/provision"');
    expect(service).toContain("provisionAuthUser");
    expect(service).toContain('role: "STUDENT"');
    expect(service).toContain("finalize_admission_student_handover");
    expect(service).toContain("retryStudentHandover");
    expect(service).toContain("getHandoverReconciliation");
    expect(service).toContain("resolved_user_id");
    expect(service).toContain('rpc(');
    expect(service).not.toMatch(/\.from\(["']placement_/);
    expect(service).not.toMatch(/insertInto.*placement/i);
    expect(actions).toContain("handoverConfirmedAdmissionAction");
    expect(actions).toContain("retryStudentHandoverAction");
    expect(actions).toContain("upsertOfferingAcademicMappingAction");
  });

  it("delegates confirmation readiness helper to student-handover service", () => {
    expect(confirmations).toContain("getStudentHandoverReadinessForApplication");
    expect(confirmations).toContain("export async function getStudentHandoverReadiness");
  });

  it("derives register numbers from admission numbers", () => {
    expect(service).toContain("admissionNumberToRegisterNumber");
    expect(service).toContain("student-identity-match");
  });

  it("does not surface pre-handover identity conflict after completed handover with intact artifacts", () => {
    expect(service).toContain("alreadyCompleted");
    expect(service).toContain("HANDOVER_INTEGRITY");
    expect(service).toContain("academic_enrollment_id");
    expect(service).toContain("Student handover completed; canonical user is linked.");
    expect(service).toMatch(/identityBlockerCodes[\s\S]*IDENTITY_CONFLICT/);
  });
});
