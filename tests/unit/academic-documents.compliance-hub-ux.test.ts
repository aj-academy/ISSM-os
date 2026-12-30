import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_LIBRARY_GROUP_LABELS } from "@/lib/academic/documents-category-groups";
import { complianceHubHref } from "@/lib/academic/document-compliance-query";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academic Documents hub UX", () => {
  it("keeps document requests primary and the file library secondary", () => {
    const hub = read("src/components/academic-document-compliance/compliance-hub.tsx");
    const page = read("src/app/(protected)/academics/admin/documents/page.tsx");
    expect(page).toContain('"tracker"');
    expect(read("src/app/(protected)/coordinator/documents/page.tsx")).toContain('"tracker"');
    expect(hub).toContain("Request Document");
    expect(hub).toContain("Pending Review");
    expect(hub).toContain("Verified");
    expect(hub).toContain("Rejected");
    expect(hub).toContain('status: "UNDER_REVIEW"');
    expect(hub).toContain('status: "VERIFIED"');
    expect(hub).not.toMatch(/APPROVED_PENDING|PUBLISH_QUEUE|INVENTED/);
    expect(hub).toContain("Personal file library");
  });

  it("exposes library group labels from existing categories only", () => {
    expect(DOCUMENT_LIBRARY_GROUP_LABELS.ALL).toBeTruthy();
    expect(DOCUMENT_LIBRARY_GROUP_LABELS.TEACHING_MATERIALS).toContain("Teaching");
    expect(DOCUMENT_LIBRARY_GROUP_LABELS.DEPARTMENT_DOCUMENTS).toContain("Department");
    expect(DOCUMENT_LIBRARY_GROUP_LABELS.STUDENT_DOCUMENTS).toContain("Student");
  });

  it("builds archived and review deep-links on existing tab ids", () => {
    expect(complianceHubHref("/academics/admin/documents", "repository", { status: "ARCHIVED" })).toContain(
      "tab=repository",
    );
    expect(complianceHubHref("/academics/admin/documents", "repository", { status: "ARCHIVED" })).toContain(
      "status=ARCHIVED",
    );
    expect(complianceHubHref("/academics/admin/documents", "queue", { status: "UNDER_REVIEW" })).toContain(
      "tab=queue",
    );
  });

  it("uses IssmDataTable and accessible icon actions in the repository", () => {
    const workspace = read("src/components/academic-documents/documents-workspace.tsx");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain("AcademicIconAction");
    expect(workspace).toContain('data-action="VIEW"');
    expect(workspace).toContain('data-action="DOWNLOAD"');
    expect(workspace).toContain("Upload Document");
  });

  it("lets MODULE_ADMIN open the admin documents page", () => {
    const page = read("src/app/(protected)/academics/admin/documents/page.tsx");
    expect(page).toContain("MODULE_ADMIN");
    expect(page).toContain("ComplianceHub");
  });
});
