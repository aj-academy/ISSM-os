import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASSESSMENT_QUEUE_HREF,
  DOCUMENT_QUEUE_HREF,
  ELIGIBILITY_QUEUE_HREF,
  getAdmissionsNavLinks,
} from "@/lib/navigation/module-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const documentsPage = read("src/app/(protected)/admissions/queues/documents/page.tsx");
const eligibilityPage = read("src/app/(protected)/admissions/queues/eligibility/page.tsx");
const assessmentsPage = read("src/app/(protected)/admissions/queues/assessments/page.tsx");
const workspace = read("src/components/admissions/operational-queue-workspace.tsx");
const service = read("src/server/services/admissions/operational-queues.ts");
const nav = read("src/lib/navigation/module-links.ts");

describe("admissions operational queues UI contracts", () => {
  it("exposes queue route pages with staff guard and list services", () => {
    expect(documentsPage).toContain("guardAdmissionsStaffRoute");
    expect(documentsPage).toContain("listDocumentQueue");
    expect(documentsPage).toContain('sidebarCurrent="documents-queue"');
    expect(documentsPage).toContain("DOCUMENT_QUEUE_HREF");

    expect(eligibilityPage).toContain("guardAdmissionsStaffRoute");
    expect(eligibilityPage).toContain("listEligibilityQueue");
    expect(eligibilityPage).toContain('sidebarCurrent="eligibility-queue"');
    expect(eligibilityPage).toContain("ELIGIBILITY_QUEUE_HREF");

    expect(assessmentsPage).toContain("guardAdmissionsStaffRoute");
    expect(assessmentsPage).toContain("listAssessmentQueue");
    expect(assessmentsPage).toContain('sidebarCurrent="assessment-queue"');
    expect(assessmentsPage).toContain("ASSESSMENT_QUEUE_HREF");
  });

  it("deep-links queue rows to application tabs for documents, eligibility, and assessment", () => {
    expect(service).toContain("?tab=documents");
    expect(service).toContain("?tab=eligibility");
    expect(service).toContain("?tab=assessment");
    expect(workspace).toContain("row.href");
    expect(workspace).toContain("AdmissionsDataTable");
    expect(workspace).toContain("AdmissionsEmptyState");
    expect(workspace).toContain("AdmissionsErrorState");
  });

  it("lists the three document / eligibility / assessment queue buckets", () => {
    expect(service).toContain("AWAITING_REVIEW");
    expect(service).toContain("REJECTED");
    expect(service).toContain("MISSING_REQUIRED");
    expect(service).toContain("INFORMATION_REQUIRED");
    expect(service).toContain("PENDING_INFORMATION");
    expect(service).toContain("NEEDS_SCHEDULING");
    expect(service).toContain("UPCOMING");
    expect(service).toContain("AWAITING_RESULT");
    expect(service).toContain("COMPLETED");
    expect(documentsPage).toContain("AWAITING_REVIEW");
    expect(eligibilityPage).toContain("INFORMATION_REQUIRED");
    expect(assessmentsPage).toContain("NEEDS_SCHEDULING");
  });

  it("exports queue href constants and shows nav keys for managers", () => {
    expect(DOCUMENT_QUEUE_HREF).toBe("/admissions/queues/documents");
    expect(ELIGIBILITY_QUEUE_HREF).toBe("/admissions/queues/eligibility");
    expect(ASSESSMENT_QUEUE_HREF).toBe("/admissions/queues/assessments");
    expect(nav).toContain("DOCUMENT_QUEUE_HREF");
    expect(nav).toContain('key: "documents-queue"');
    expect(nav).toContain('key: "eligibility-queue"');
    expect(nav).toContain('key: "assessment-queue"');

    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    const keys = manager.map((link) => link.key);
    expect(keys).toContain("documents-queue");
    expect(keys).toContain("eligibility-queue");
    expect(keys).toContain("assessment-queue");
    expect(manager.find((l) => l.key === "documents-queue")?.href).toBe(DOCUMENT_QUEUE_HREF);
    expect(manager.find((l) => l.key === "eligibility-queue")?.href).toBe(ELIGIBILITY_QUEUE_HREF);
    expect(manager.find((l) => l.key === "assessment-queue")?.href).toBe(ASSESSMENT_QUEUE_HREF);

    const counsellor = getAdmissionsNavLinks(false, false, "Counsellor");
    expect(counsellor.some((l) => l.key === "documents-queue")).toBe(false);
    expect(counsellor.some((l) => l.key === "assessment-queue")).toBe(false);

    const reviewer = getAdmissionsNavLinks(false, false, "Application Reviewer");
    expect(reviewer.some((l) => l.key === "documents-queue")).toBe(true);
    expect(reviewer.some((l) => l.key === "eligibility-queue")).toBe(true);
    expect(reviewer.some((l) => l.key === "assessment-queue")).toBe(false);
  });
});
