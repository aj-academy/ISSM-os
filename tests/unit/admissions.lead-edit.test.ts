import { describe, expect, it } from "vitest";
import { admissionLeadDetailsUpdateSchema } from "@/lib/validation/admissions";
import { leadEditDraftFromLead, validateLeadEditDraft } from "@/lib/admissions/lead-edit";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AdmissionLeadListItem } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const validDraft = {
  firstName: "Asha",
  lastName: "Rao",
  email: "asha@example.com",
  mobile: "9800000001",
  alternateMobile: "",
  programmeId: "",
  admissionProgramOfferingId: "",
  collegeName: "",
  collegeDegree: "",
};

describe("lead details edit", () => {
  it("validates email, mobile, and alternate mobile with the existing lead schema rules", () => {
    expect(validateLeadEditDraft(validDraft)).toEqual({});
    expect(validateLeadEditDraft({ ...validDraft, email: "not-an-email" }).email).toMatch(/valid email/i);
    expect(validateLeadEditDraft({ ...validDraft, mobile: "12" }).mobile).toMatch(/valid mobile/i);
    expect(
      validateLeadEditDraft({ ...validDraft, alternateMobile: "abc" }).alternateMobile,
    ).toMatch(/alternate mobile/i);
    expect(validateLeadEditDraft({ ...validDraft, email: "" }).email).toBeUndefined();
  });

  it("prefills the modal from the current lead", () => {
    const draft = leadEditDraftFromLead({
      first_name: "Asha",
      last_name: "-",
      email: null,
      mobile: "9800000001",
      alternate_mobile: null,
      programme_id: null,
      admission_program_offering_id: null,
      college_name: "City College",
      college_degree: "BCom",
    } as AdmissionLeadListItem);
    expect(draft.firstName).toBe("Asha");
    expect(draft.lastName).toBe("");
    expect(draft.collegeName).toBe("City College");
    expect(draft.collegeDegree).toBe("BCom");
  });

  it("rejects protected fields through the strict details schema", () => {
    const parsed = admissionLeadDetailsUpdateSchema.safeParse({
      id: "aaaaaaaa-1111-4000-8000-000000000001",
      firstName: "Asha",
      lastName: "Rao",
      mobile: "9800000001",
      source: "WALK_IN",
      assignedToUserId: "aaaaaaaa-4444-4000-8000-000000000001",
      status: "NEW",
    });
    expect(parsed.success).toBe(false);
  });

  it("reuses writer permission and the existing updateLead API", () => {
    const service = read("src/server/services/admissions/lead-edit.ts");
    expect(service).toContain("requireAdmissionsLeadsWriter");
    expect(service).toContain("updateLead(");
    expect(service).toContain("getLead(");
    expect(service).not.toContain("assignedToUserId");
    expect(service).toContain("source: current.source");
  });
});
