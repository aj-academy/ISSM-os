import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  canManageAcademicComplianceRequirements,
  canReviewAcademicComplianceSubmissions,
  canUploadAcademicComplianceSubmissions,
  canViewAcademicComplianceChecklist,
  canViewAcademicComplianceTracker,
} from "@/types/academic-document-compliance";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("academic document compliance authz contracts", () => {
  it("encodes the approved role matrix in code", () => {
    expect(canManageAcademicComplianceRequirements("ACADEMIC_ADMIN")).toBe(true);
    expect(canManageAcademicComplianceRequirements("FACULTY_COORDINATOR")).toBe(false);
    expect(canManageAcademicComplianceRequirements("FACULTY")).toBe(false);
    expect(canManageAcademicComplianceRequirements("STUDENT")).toBe(false);

    expect(canViewAcademicComplianceTracker("ACADEMIC_ADMIN")).toBe(true);
    expect(canViewAcademicComplianceTracker("FACULTY_COORDINATOR")).toBe(true);
    expect(canViewAcademicComplianceTracker("FACULTY")).toBe(false);
    expect(canViewAcademicComplianceTracker("STUDENT")).toBe(false);

    expect(canReviewAcademicComplianceSubmissions("ACADEMIC_ADMIN")).toBe(true);
    expect(canReviewAcademicComplianceSubmissions("FACULTY_COORDINATOR")).toBe(true);
    expect(canReviewAcademicComplianceSubmissions("FACULTY")).toBe(false);
    expect(canReviewAcademicComplianceSubmissions("STUDENT")).toBe(false);

    expect(canUploadAcademicComplianceSubmissions("STUDENT")).toBe(true);
    expect(canUploadAcademicComplianceSubmissions("ACADEMIC_ADMIN")).toBe(false);
    expect(canUploadAcademicComplianceSubmissions("FACULTY")).toBe(false);
    expect(canUploadAcademicComplianceSubmissions("FACULTY_COORDINATOR")).toBe(false);

    expect(canViewAcademicComplianceChecklist("STUDENT")).toBe(true);
    expect(canViewAcademicComplianceChecklist("ACADEMIC_ADMIN")).toBe(false);
  });

  it("wires compliance hubs without changing faculty personal-only documents", () => {
    expect(academicsAdminNavLinks.find((link) => link.key === "documents")?.href).toBe(
      "/academics/admin/documents",
    );

    expect(read("src/app/(protected)/academics/admin/documents/page.tsx")).toContain(
      "ComplianceHub",
    );
    expect(read("src/app/(protected)/coordinator/documents/page.tsx")).toContain("ComplianceHub");
    expect(read("src/app/(protected)/coordinator/documents/page.tsx")).toContain(
      "showRequirementsTab: false",
    );
    expect(read("src/app/(protected)/student/documents/page.tsx")).toContain(
      "StudentComplianceWorkspace",
    );
    expect(read("src/app/(protected)/faculty/teaching-materials/page.tsx")).toContain(
      "FacultyTeachingMaterialsWorkspace",
    );
    expect(read("src/app/(protected)/faculty/teaching-materials/page.tsx")).not.toContain(
      "ComplianceHub",
    );
    expect(read("src/app/(protected)/faculty/documents/page.tsx")).toContain(
      "/academics/faculty/teaching-materials",
    );
    expect(read("src/app/(protected)/faculty/documents/page.tsx")).not.toContain("ComplianceHub");

    const requirements = read(
      "src/server/services/academic-document-compliance/requirements.ts",
    );
    expect(requirements).toContain("upsert_academic_document_requirement");
    expect(requirements).toContain("deactivate_academic_document_requirement");
    expect(requirements).not.toMatch(/createServiceRole|SUPABASE_SECRET_KEY|service_role/i);

    const submissions = read(
      "src/server/services/academic-document-compliance/submissions.ts",
    );
    expect(submissions).toContain("register_academic_document_submission");
    expect(submissions).toContain("transition_academic_document_submission");
    expect(submissions).toContain("ACADEMIC_DOCUMENTS_BUCKET");
    expect(submissions).not.toMatch(/admission-documents/);
  });
});
