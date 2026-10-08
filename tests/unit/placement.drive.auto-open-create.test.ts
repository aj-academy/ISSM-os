import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { driveInputSchema } from "@/lib/validation/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const companyId = "22222222-2222-4222-8222-222222222222";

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

describe("placement drive auto-open on create", () => {
  const service = read("src/server/services/placement/drives.ts");
  const actions = read("src/server/actions/placement.ts");
  const workspace = read("src/components/placement/drive-workspace.tsx");
  const pool = read("src/components/placement/qualification-candidate-pool.tsx");

  it("persists newly created drives as OPEN, never IN_PROGRESS", () => {
    const createFn = service.slice(
      service.indexOf("export async function createPlacementDrive"),
      service.indexOf("export async function updateDraftPlacementDrive"),
    );
    expect(createFn).toContain('update({ status: "OPEN", updated_by: session.user.id })');
    expect(createFn).toContain('row.status !== "OPEN"');
    expect(createFn).not.toContain("IN_PROGRESS");
    expect(actions).toContain("Requirement created and opened.");
  });

  it("keeps application_audience independent of drive status OPEN", () => {
    expect(
      driveInputSchema.safeParse(baseDriveInput({ applicationAudience: "RESTRICTED" })).success,
    ).toBe(true);
    expect(driveInputSchema.safeParse(baseDriveInput({ applicationAudience: "OPEN" })).success).toBe(
      true,
    );
    expect(service).toContain("application_audience: data.applicationAudience");
    expect(service).toContain('status: "OPEN"');
  });

  it("supports typed/PDF × ISSM/Company Form create shapes under auto-open", () => {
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

    const createFn = service.slice(
      service.indexOf("export async function createPlacementDrive"),
      service.indexOf("export async function updateDraftPlacementDrive"),
    );
    expect(createFn).toContain('data.jdSource === "PDF"');
    expect(createFn).toContain("attachPlacementJdPdf");
    expect(service).toContain("resolvedCompanyApplicationUrl");
    expect(service).toContain("toWriteRow(data, session.user.id, { jdMode: \"create\" })");
  });

  it("promotes to OPEN only after successful create/PDF attach; PDF failure stays pre-OPEN", () => {
    const createFn = service.slice(
      service.indexOf("export async function createPlacementDrive"),
      service.indexOf("export async function updateDraftPlacementDrive"),
    );
    const pdfAttachAt = createFn.indexOf("attachPlacementJdPdf");
    const promoteAt = createFn.indexOf('update({ status: "OPEN"');
    expect(pdfAttachAt).toBeGreaterThan(-1);
    expect(promoteAt).toBeGreaterThan(pdfAttachAt);
    expect(createFn).toContain("Requirement created, but the JD PDF could not be attached.");
  });

  it("preserves manual Open for existing DRAFT drives only", () => {
    expect(workspace).toContain('label="Open"');
    expect(workspace).toContain("openPlacementDriveAction");
    expect(workspace).toMatch(/status === "DRAFT"[\s\S]{0,240}label="Open"/);
    expect(service).toContain("export async function openPlacementDrive");
    expect(service).toContain('nextStatus: "OPEN"');
  });

  it("keeps Candidate Pool editable for OPEN drives after auto-open create", () => {
    expect(pool).toContain('status !== "DRAFT" && status !== "OPEN"');
  });
});
