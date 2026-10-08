import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertPlacementJdStorageTarget,
  buildPlacementJdStoragePath,
  sanitizePlacementJdFileName,
  validatePlacementJdPdfUpload,
} from "@/lib/placement/jd-pdf";
import { validateCompanyApplicationUrl } from "@/lib/placement/company-application-url";
import { driveInputSchema } from "@/lib/validation/placement";
import {
  PLACEMENT_DOCUMENTS_BUCKET,
  PLACEMENT_JD_PDF_MAX_BYTES,
  PLACEMENT_JD_PDF_MIME,
} from "@/types/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const institutionId = "11111111-1111-4111-8111-111111111111";
const companyId = "22222222-2222-4222-8222-222222222222";
const driveId = "33333333-3333-4333-8333-333333333333";

function baseDriveInput(overrides: Record<string, unknown> = {}) {
  return {
    companyId,
    title: "Campus Analyst",
    jobRole: "Analyst",
    jobDescription: "Build reports and support clients.",
    jdSource: "TYPED",
    employmentType: "FULL_TIME",
    ctcMin: null,
    ctcMax: null,
    ctcCurrency: "INR",
    jobLocation: "Bengaluru",
    workMode: "HYBRID",
    applicationAudience: "RESTRICTED",
    applicationMethod: "ISSM",
    companyApplicationUrl: null,
    registrationOpensAt: null,
    registrationDeadline: null,
    driveStartAt: null,
    driveEndAt: null,
    internalNotes: null,
    ...overrides,
  };
}

describe("placement JD + company application flow", () => {
  it("1–4 accepts new typed/PDF JD with ISSM or Company Form create shapes", () => {
    expect(driveInputSchema.safeParse(baseDriveInput({ jdSource: "TYPED", applicationMethod: "ISSM" })).success).toBe(
      true,
    );
    expect(driveInputSchema.safeParse(baseDriveInput({ jdSource: "PDF", applicationMethod: "ISSM" })).success).toBe(
      true,
    );
    expect(
      driveInputSchema.safeParse(
        baseDriveInput({
          jdSource: "TYPED",
          applicationMethod: "COMPANY_FORM",
          companyApplicationUrl: "https://company.com/careers/apply",
        }),
      ).success,
    ).toBe(true);
    expect(
      driveInputSchema.safeParse(
        baseDriveInput({
          jdSource: "PDF",
          applicationMethod: "COMPANY_FORM",
          companyApplicationUrl: "https://company.com/careers/apply",
        }),
      ).success,
    ).toBe(true);
  });

  it("5–8 edit transitions keep jdSource and applicationMethod explicit", () => {
    expect(driveInputSchema.safeParse(baseDriveInput({ jdSource: "PDF" })).success).toBe(true);
    expect(
      driveInputSchema.safeParse(
        baseDriveInput({
          jdSource: "TYPED",
          jobDescription: "Updated typed JD",
        }),
      ).success,
    ).toBe(true);
    expect(
      driveInputSchema.safeParse(
        baseDriveInput({
          applicationMethod: "COMPANY_FORM",
          companyApplicationUrl: "https://acme.test/apply",
        }),
      ).success,
    ).toBe(true);
    expect(
      driveInputSchema.safeParse(
        baseDriveInput({
          applicationMethod: "ISSM",
          companyApplicationUrl: null,
        }),
      ).success,
    ).toBe(true);

    const drives = read("src/server/services/placement/drives.ts");
    expect(drives).toContain('data.jdSource === "TYPED" && before.jd_source === "PDF"');
    expect(drives).toContain("clearPlacementJdPdf");
    expect(drives).toContain("attachPlacementJdPdf");
    expect(drives).toContain("keepExistingPdf");
  });

  it("9–10 rejects non-PDF and oversized JD uploads", () => {
    expect(
      validatePlacementJdPdfUpload({
        fileName: "brief.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        byteSize: 1024,
      }).ok,
    ).toBe(false);
    expect(
      validatePlacementJdPdfUpload({
        fileName: "brief.pdf",
        mimeType: "image/png",
        byteSize: 1024,
      }).ok,
    ).toBe(false);
    expect(
      validatePlacementJdPdfUpload({
        fileName: "brief.pdf",
        mimeType: PLACEMENT_JD_PDF_MIME,
        byteSize: PLACEMENT_JD_PDF_MAX_BYTES + 1,
      }).ok,
    ).toBe(false);
    expect(
      validatePlacementJdPdfUpload({
        fileName: "brief.pdf",
        mimeType: PLACEMENT_JD_PDF_MIME,
        byteSize: 2048,
      }).ok,
    ).toBe(true);
  });

  it("11–13 scopes upload path and rejects arbitrary bucket/path", () => {
    const storagePath = buildPlacementJdStoragePath({
      institutionId,
      driveId,
      fileName: sanitizePlacementJdFileName("Role Brief.PDF"),
    });
    expect(storagePath).toBe(`${institutionId}/drives/${driveId}/jd/Role Brief.PDF`);
    expect(() =>
      assertPlacementJdStorageTarget({
        bucket: PLACEMENT_DOCUMENTS_BUCKET,
        path: storagePath,
        institutionId,
        driveId,
      }),
    ).not.toThrow();
    expect(() =>
      assertPlacementJdStorageTarget({
        bucket: "public-uploads",
        path: storagePath,
        institutionId,
        driveId,
      }),
    ).toThrow(/PLACEMENT_JD_BUCKET_REJECTED/);
    expect(() =>
      assertPlacementJdStorageTarget({
        bucket: PLACEMENT_DOCUMENTS_BUCKET,
        path: `${institutionId}/other/${driveId}/jd/x.pdf`,
        institutionId,
        driveId,
      }),
    ).toThrow(/PLACEMENT_JD_PATH_REJECTED/);
    expect(() =>
      assertPlacementJdStorageTarget({
        bucket: PLACEMENT_DOCUMENTS_BUCKET,
        path: `${institutionId}/drives/${driveId}/jd/../secret.pdf`,
        institutionId,
        driveId,
      }),
    ).toThrow(/PLACEMENT_JD_PATH_REJECTED/);
  });

  it("14–17 validates company application URLs server-side", () => {
    expect(
      driveInputSchema.safeParse(
        baseDriveInput({ applicationMethod: "COMPANY_FORM", companyApplicationUrl: null }),
      ).success,
    ).toBe(false);
    expect(validateCompanyApplicationUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateCompanyApplicationUrl("data:text/html,hi").ok).toBe(false);
    expect(validateCompanyApplicationUrl("https://company.com/careers/apply").ok).toBe(true);
    expect(validateCompanyApplicationUrl("http://intranet.example/apply").ok).toBe(true);

    const drives = read("src/server/services/placement/drives.ts");
    expect(drives).toContain("validateCompanyApplicationUrl");
    expect(drives).toContain("resolvedCompanyApplicationUrl");
  });

  it("18–20 student typed JD display, signed PDF URL auth, no student upload", () => {
    const detail = read("src/components/placement/student-opportunity-detail-workspace.tsx");
    const jdDocs = read("src/server/services/placement/jd-documents.ts");
    const actions = read("src/server/actions/placement.ts");
    expect(detail).toContain('detail.jd_source === "PDF"');
    expect(detail).toContain("detail.job_description");
    expect(detail).toContain('mode="student"');
    expect(jdDocs).toContain("getStudentPlacementJdPdfSignedUrl");
    expect(jdDocs).toContain("createSignedUrl");
    expect(jdDocs).toContain('await requireRole(["STUDENT"])');
    expect(jdDocs).toContain("listStudentEligibleOpenDrives");
    expect(actions).toContain("getStudentPlacementJdPdfUrlAction");
    expect(jdDocs).not.toMatch(/requireRole\(\["STUDENT"\]\)[\s\S]{0,400}attachPlacementJdPdf/);
    expect(actions).not.toMatch(/STUDENT[\s\S]{0,200}attachPlacementJdPdf/);
  });

  it("21–25 reuses placement_registrations for ISSM and company form without fake submission", () => {
    const registrations = read("src/server/services/placement/registrations.ts");
    const detail = read("src/components/placement/student-opportunity-detail-workspace.tsx");
    expect(registrations).toContain("respondToPlacementDrive");
    expect(registrations).toContain("applyCompanyFormPlacementDrive");
    expect(registrations).toContain('response: "REGISTERED"');
    expect(registrations).toContain(".is(\"company_form_opened_at\", null)");
    expect(registrations).toContain("company_form_opened_at");
    expect(detail).toContain("Company Form Opened");
    expect(detail).toContain("Open Company Form Again");
    expect(detail).not.toContain("Application Submitted");
    expect(detail).not.toMatch(/Submitted.*company form/i);
  });

  it("26–28 preserves OPEN/RESTRICTED audience and placement identity path", () => {
    const registrations = read("src/server/services/placement/registrations.ts");
    const form = read("src/components/placement/drive-form.tsx");
    expect(form).toContain("applicationAudience");
    expect(registrations).toContain("listStudentEligibleOpenDrives");
    expect(registrations).toContain("currentPlacementJourneyIdentityId");
    expect(registrations).toContain("getStudentOpportunityDetail");
  });

  it("29 legacy drives default to TYPED + ISSM in UI and detail mapping", () => {
    const overview = read("src/components/placement/drive-overview.tsx");
    const workspace = read("src/components/placement/drive-workspace.tsx");
    const registrations = read("src/server/services/placement/registrations.ts");
    expect(overview).toContain('drive.jd_source ?? "TYPED"');
    expect(overview).toContain('drive.application_method ?? "ISSM"');
    expect(workspace).toContain('row.jd_source ?? "TYPED"');
    expect(workspace).toContain('row.application_method ?? "ISSM"');
    expect(registrations).toContain('?? "TYPED"');
    expect(registrations).toContain('?? "ISSM"');
  });

  it("30 hiring journey remains untouched by company-form / JD work", () => {
    const hiringFlow = read("src/lib/placement/hiring-flow.ts");
    const journeyUi = read("src/components/placement/selection-stage-workspace.tsx");
    const attendanceUi = read("src/components/placement/attendance-workspace.tsx");
    expect(hiringFlow).not.toContain("company_application_url");
    expect(hiringFlow).not.toContain("jd_source");
    expect(hiringFlow).not.toContain("COMPANY_FORM");
    expect(journeyUi).not.toContain("Company Tests");
    expect(attendanceUi).not.toContain("company_form_opened_at");
  });

  it("wires create-then-upload PDF, student detail route, and staff roster visibility", () => {
    const drives = read("src/server/services/placement/drives.ts");
    const form = read("src/components/placement/drive-form.tsx");
    const page = read("src/app/(protected)/placements/my-drives/[driveId]/page.tsx");
    const roster = read("src/components/placement/drive-students-panel.tsx");
    const overview = read("src/components/placement/drive-overview.tsx");

    expect(drives).toContain('jdMode: "create"');
    expect(drives).toContain("Requirement created, but the JD PDF could not be attached");
    expect(form).toContain("Type JD");
    expect(form).toContain("Upload JD PDF");
    expect(form).toContain("PLACEMENT_APPLICATION_METHOD_LABELS");
    expect(form).toContain("Application Method");
    expect(form).toContain("companyApplicationUrl");
    expect(read("src/types/placement.ts")).toContain("ISSM Application");
    expect(read("src/types/placement.ts")).toContain("Company Application Form");
    expect(page).toContain("getStudentOpportunityDetail");
    expect(page).toContain("StudentOpportunityDetailWorkspace");
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS", ["STUDENT"])');
    expect(roster).toContain("Company Form · Form Opened");
    expect(roster).toContain("ISSM Application");
    expect(overview).toContain("ViewPlacementJdPdfButton");
    expect(overview).toContain("Open company form");
  });
});
