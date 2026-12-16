import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";
import {
  FACULTY_TEACHING_MATERIALS_PATH,
  STUDENT_TEACHING_MATERIALS_PATH,
} from "@/lib/academic/teaching-materials-ui";
import { validateAcademicTeachingMaterialUploadInput } from "@/lib/validation/academic-teaching-materials";
import {
  ACADEMIC_TEACHING_MATERIAL_CATEGORIES,
  ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_BYTES,
} from "@/types/academic-teaching-materials";
import { NOTIFICATION_EVENT_KEYS } from "@/types/notifications";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academic Teaching Materials foundation", () => {
  it("wires faculty and student Teaching Materials nav", () => {
    expect(facultyNavLinks.find((l) => l.key === "teaching-materials")?.href).toBe(
      FACULTY_TEACHING_MATERIALS_PATH,
    );
    expect(facultyNavLinks.find((l) => l.key === "teaching-materials")?.label).toBe(
      "Teaching Materials",
    );
    expect(facultyNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/faculty/documents",
    );

    expect(studentNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/student/documents",
    );
    expect(studentNavLinks.find((l) => l.key === "teaching-materials")?.href).toBe(
      STUDENT_TEACHING_MATERIALS_PATH,
    );
  });

  it("exposes the approved categories and rejects unsafe upload input", () => {
    expect(ACADEMIC_TEACHING_MATERIAL_CATEGORIES).toEqual([
      "LECTURE_NOTES",
      "ASSIGNMENT",
      "READING",
      "SLIDES",
      "REFERENCE",
      "OTHER",
    ]);

    const ok = validateAcademicTeachingMaterialUploadInput({
      title: "Week 1 notes",
      category: "LECTURE_NOTES",
      subjectId: "11111111-1111-4111-8111-111111111111",
      programmeId: "22222222-2222-4222-8222-222222222222",
      batchId: "33333333-3333-4333-8333-333333333333",
      semesterId: "44444444-4444-4444-8444-444444444444",
      assignmentIds: ["55555555-5555-4555-8555-555555555555"],
      publish: false,
      fileName: "notes.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
    });
    expect(ok).toEqual([]);

    const badExt = validateAcademicTeachingMaterialUploadInput({
      title: "Week 1 notes",
      category: "LECTURE_NOTES",
      subjectId: "11111111-1111-4111-8111-111111111111",
      programmeId: "22222222-2222-4222-8222-222222222222",
      batchId: "33333333-3333-4333-8333-333333333333",
      semesterId: "44444444-4444-4444-8444-444444444444",
      assignmentIds: ["55555555-5555-4555-8555-555555555555"],
      publish: false,
      fileName: "notes.exe",
      mimeType: "application/pdf",
      byteSize: 1024,
    });
    expect(badExt.some((i) => i.field === "fileName")).toBe(true);

    const tooBig = validateAcademicTeachingMaterialUploadInput({
      title: "Week 1 notes",
      category: "LECTURE_NOTES",
      subjectId: "11111111-1111-4111-8111-111111111111",
      programmeId: "22222222-2222-4222-8222-222222222222",
      batchId: "33333333-3333-4333-8333-333333333333",
      semesterId: "44444444-4444-4444-8444-444444444444",
      assignmentIds: ["55555555-5555-4555-8555-555555555555"],
      publish: false,
      fileName: "notes.pdf",
      mimeType: "application/pdf",
      byteSize: ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_BYTES + 1,
    });
    expect(tooBig.some((i) => i.field === "byteSize")).toBe(true);
  });

  it("faculty page uses FacultyTeachingMaterialsWorkspace; student page is read-only", () => {
    const facultyPage = read("src/app/(protected)/faculty/teaching-materials/page.tsx");
    expect(facultyPage).toContain("FacultyTeachingMaterialsWorkspace");
    expect(facultyPage).not.toContain("DocumentsWorkspace");
    expect(facultyPage).not.toContain("ComplianceHub");

    const studentPage = read("src/app/(protected)/student/teaching-materials/page.tsx");
    expect(studentPage).toContain("StudentTeachingMaterialsWorkspace");
    expect(studentPage).not.toContain("uploadAcademicTeachingMaterial");
    expect(studentPage).not.toContain("/api/academics/teaching-materials/upload");

    const studentWorkspace = read(
      "src/components/academic-teaching-materials/student-teaching-materials-workspace.tsx",
    );
    expect(studentWorkspace).not.toContain("uploadWithProgress");
    expect(studentWorkspace).not.toContain("Save Draft");
    expect(studentWorkspace).not.toContain("Publish to Students");
    expect(studentWorkspace).toContain('icon="view"');
    expect(studentWorkspace).toContain('icon="download"');
  });

  it("registers TEACHING_MATERIAL_PUBLISHED and avoids service-role in the service", () => {
    expect(NOTIFICATION_EVENT_KEYS).toContain("TEACHING_MATERIAL_PUBLISHED");
    const service = read("src/server/services/academic-teaching-materials/service.ts");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).toContain("register_academic_teaching_material");
    expect(service).not.toMatch(/SUPABASE_SECRET_KEY|createServiceRole|service_role/i);
    expect(service).toContain("ACADEMIC_TEACHING_MATERIALS_BUCKET");
  });
});
