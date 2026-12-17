import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  canArchiveAcademicDocuments,
  canUploadAcademicDocuments,
  ACADEMIC_DOCUMENTS_DEFERRED_MESSAGE,
} from "@/lib/academic/documents-service-contract";
import { documentsUploadEnabled } from "@/lib/academic/documents-ui";
import { validateAcademicDocumentUploadInput } from "@/lib/validation/academic-documents";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academic Documents foundation", () => {
  it("adds Documents routes and nav for all academic roles", () => {
    expect(academicsAdminNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/admin/documents",
    );
    expect(coordinatorNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/coordinator/documents",
    );
    expect(facultyNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/faculty/documents",
    );
    expect(facultyNavLinks.find((l) => l.key === "teaching-materials")?.href).toBe(
      "/academics/faculty/teaching-materials",
    );
    expect(studentNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/student/documents",
    );
    expect(read("src/app/(protected)/faculty/teaching-materials/page.tsx")).toContain(
      "FacultyTeachingMaterialsWorkspace",
    );
    expect(read("src/app/(protected)/faculty/documents/page.tsx")).toContain("FacultyDocumentsHub");
    expect(read("src/app/(protected)/academics/admin/documents/page.tsx")).toContain(
      "ComplianceHub",
    );
    expect(read("src/app/(protected)/coordinator/documents/page.tsx")).toContain("ComplianceHub");
    expect(read("src/app/(protected)/student/documents/page.tsx")).toContain(
      "StudentComplianceWorkspace",
    );
  });

  it("validates MIME + extension together and rejects unsafe names", () => {
    const ok = validateAcademicDocumentUploadInput({
      ownerType: "STUDENT",
      ownerProfileId: "profile-1",
      category: "STUDENT_CERTIFICATE",
      title: "Certificate",
      fileName: "cert.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
    });
    expect(ok).toEqual([]);

    const badExt = validateAcademicDocumentUploadInput({
      ownerType: "STUDENT",
      ownerProfileId: "profile-1",
      category: "STUDENT_CERTIFICATE",
      title: "Certificate",
      fileName: "cert.exe",
      mimeType: "application/pdf",
      byteSize: 1024,
    });
    expect(badExt.some((i) => i.field === "fileName")).toBe(true);

    const pathTraversal = validateAcademicDocumentUploadInput({
      ownerType: "FACULTY",
      ownerProfileId: "profile-1",
      category: "FACULTY_SUPPORTING_FILE",
      title: "Notes",
      fileName: "../secret.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
    });
    expect(pathTraversal.some((i) => i.field === "fileName")).toBe(true);
  });

  it("enables READY persistence helpers and never fakes upload success copy", () => {
    expect(documentsUploadEnabled("UNAVAILABLE")).toBe(false);
    expect(documentsUploadEnabled("NOT_CONFIGURED")).toBe(false);
    expect(documentsUploadEnabled("READY")).toBe(true);
    expect(canUploadAcademicDocuments("STUDENT")).toBe(true);
    expect(canArchiveAcademicDocuments("STUDENT")).toBe(false);

    const service = read("src/server/services/academic-documents/service.ts");
    expect(service).toContain('return "READY"');
    expect(service).toContain("register_academic_document");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(ACADEMIC_DOCUMENTS_DEFERRED_MESSAGE).toMatch(/not configured/i);
    expect(service).not.toMatch(/mockDocuments|fake upload success/i);

    const ui = read("src/components/academic-documents/documents-workspace.tsx");
    expect(ui).toContain("uploadAcademicDocumentAction");
    expect(ui).not.toMatch(/Upload succeeded|mock document/i);
  });

  it("does not introduce service-role or admissions bucket coupling", () => {
    const service = read("src/server/services/academic-documents/service.ts");
    expect(service).not.toMatch(/SUPABASE_SECRET_KEY|createServiceRole|service_role/i);
    expect(service).not.toMatch(/admission-documents/);
  });
});
