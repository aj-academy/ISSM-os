import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { admissionConfirmationCancelSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/admission-confirmations.ts");
const actions = read("src/server/actions/admissions-confirmations.ts");
const authz = read("src/lib/admissions/access.ts");
const confirmationAuthz = read("src/server/authz/admissions.ts");

describe("admissions post-handover cancellation service contracts", () => {
  it("passes acknowledge + academic impact into cancel RPC", () => {
    expect(service).toContain("export async function cancelAdmissionConfirmation");
    expect(service).toContain("export async function getAdmissionCancellationContext");
    expect(service).toContain('rpc("cancel_admission_confirmation"');
    expect(service).toContain("p_acknowledge_academic_impact");
    expect(service).toContain("p_academic_impact");
    expect(service).toContain('rpc("get_admission_cancellation_context"');
    expect(actions).toContain("cancelAdmissionConfirmationAction");
  });

  it("requires reason and supports post-handover acknowledgment fields", () => {
    const missingReason = admissionConfirmationCancelSchema.safeParse({
      id: "11111111-1111-1111-1111-111111111111",
      reason: "   ",
    });
    expect(missingReason.success).toBe(false);

    const preHandover = admissionConfirmationCancelSchema.safeParse({
      id: "11111111-1111-1111-1111-111111111111",
      reason: "Applicant withdrew before handover",
    });
    expect(preHandover.success).toBe(true);
    if (preHandover.success) {
      expect(preHandover.data.acknowledgeAcademicImpact).toBeFalsy();
    }

    const postHandover = admissionConfirmationCancelSchema.safeParse({
      id: "11111111-1111-1111-1111-111111111111",
      reason: "Offer revoked after enrolment",
      acknowledgeAcademicImpact: "true",
      academicImpact: "CLOSE_ACTIVE_ENROLMENT",
    });
    expect(postHandover.success).toBe(true);
    if (postHandover.success) {
      expect(postHandover.data.acknowledgeAcademicImpact).toBe(true);
      expect(postHandover.data.academicImpact).toBe("CLOSE_ACTIVE_ENROLMENT");
    }
  });

  it("keeps cancellation restricted to confirmation managers", () => {
    expect(authz).toContain("canManageAdmissionsConfirmations");
    expect(confirmationAuthz).toContain("requireAdmissionsConfirmationManager");
    expect(service).toContain("requireAdmissionsConfirmationManager");
    expect(authz).not.toMatch(/COUNSELLOR[\s\S]{0,80}canManageAdmissionsConfirmations/);
  });

  it("does not create duplicate students or enrolments on cancel", () => {
    expect(service).not.toMatch(/\.from\(["']student_profiles["']\)\.insert/);
    expect(service).not.toMatch(/\.from\(["']student_academic_enrolments["']\)\.insert/);
    expect(service).not.toMatch(/\.from\(["']users["']\)\.delete/);
  });
});
