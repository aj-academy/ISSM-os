import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isAllowedAcademicComplianceTransition,
  isAcademicComplianceReasonRequired,
  canReviewAcademicComplianceSubmissions,
  canManageAcademicComplianceRequirements,
  canUploadAcademicComplianceSubmissions,
} from "@/types/academic-document-compliance";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrations = [
  "supabase/migrations/20261023090000_academic_student_document_compliance.sql",
  "supabase/migrations/20261023091500_academic_compliance_match_row_security.sql",
  "supabase/migrations/20261023093000_academic_compliance_helper_execute_grants.sql",
].map(read);

describe("E4 compliance security contracts", () => {
  it("denies invalid transitions and requires reject/correction reasons", () => {
    expect(isAllowedAcademicComplianceTransition("VERIFIED", "REJECTED")).toBe(false);
    expect(isAllowedAcademicComplianceTransition("UPLOADED", "UPLOADED")).toBe(false);
    expect(isAllowedAcademicComplianceTransition("REJECTED", "VERIFIED")).toBe(false);
    expect(isAllowedAcademicComplianceTransition("CORRECTION_REQUIRED", "VERIFIED")).toBe(false);
    expect(isAllowedAcademicComplianceTransition("UPLOADED", "VERIFIED")).toBe(true);
    expect(isAllowedAcademicComplianceTransition("UPLOADED", "CORRECTION_REQUIRED")).toBe(true);
    expect(isAcademicComplianceReasonRequired("REJECTED")).toBe(true);
    expect(isAcademicComplianceReasonRequired("CORRECTION_REQUIRED")).toBe(true);
    expect(isAcademicComplianceReasonRequired("VERIFIED")).toBe(false);
  });

  it("keeps Subject Faculty out of compliance review/manage/upload", () => {
    expect(canReviewAcademicComplianceSubmissions("FACULTY")).toBe(false);
    expect(canManageAcademicComplianceRequirements("FACULTY")).toBe(false);
    expect(canUploadAcademicComplianceSubmissions("FACULTY")).toBe(false);
    expect(canUploadAcademicComplianceSubmissions("STUDENT")).toBe(true);
    expect(canReviewAcademicComplianceSubmissions("FACULTY_COORDINATOR")).toBe(true);
  });

  it("forces RLS, scopes coordinator review, and hardens submission storage", () => {
    const primary = migrations[0];
    expect(primary).toContain("force row level security");
    expect(primary).toContain("academic_compliance_coordinator_can_review_student");
    expect(primary).toContain("set search_path = public");
    expect(primary).toContain("security definer");
    expect(primary).toContain("when 'SUBMISSION' then");
    expect(primary).toContain("Class Teacher review is intentionally NOT granted");
    expect(primary).not.toMatch(/is_class_teacher/i);
  });

  it("sets row_security off on matching helper and restores EXECUTE grants", () => {
    expect(migrations[1]).toContain("set row_security = off");
    expect(migrations[2]).toContain(
      "grant execute on function public.academic_document_requirement_matches_student",
    );
    expect(migrations[2]).toContain(
      "grant execute on function public.academic_compliance_can_review_student",
    );
    expect(migrations[2]).toContain(
      "grant execute on function public.academic_compliance_coordinator_can_review_student",
    );
  });

  it("keeps review events append-only for authenticated clients", () => {
    const primary = migrations[0];
    expect(primary).toContain("grant select on table public.academic_document_review_events");
    expect(primary).not.toMatch(
      /grant\s+(insert|update|delete).*academic_document_review_events/i,
    );
  });
});
