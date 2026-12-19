import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deriveAcademicsHandoverWorkspaceStatus } from "@/lib/academic/admissions-handover-status";

describe("academics admissions handover workspace status", () => {
  it("maps completed handovers to Activated", () => {
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: "COMPLETED",
      }),
    ).toBe("ACTIVATED");
  });

  it("maps a confirmed admission without an academic mapping to pending intake", () => {
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: null,
      }),
    ).toBe("READY");
  });

  it("maps confirmed + mapping + pending to Ready", () => {
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: "PENDING",
      }),
    ).toBe("READY");
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: null,
      }),
    ).toBe("READY");
  });

  it("maps identity and failed states to Exceptions", () => {
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: "NEEDS_REVIEW",
        failureCode: "IDENTITY_AMBIGUOUS",
      }),
    ).toBe("EXCEPTIONS");
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: "FAILED",
      }),
    ).toBe("EXCEPTIONS");
  });

  it("keeps a confirmed student Ready when no auth user is linked yet", () => {
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: null,
        trustedIdentityPresent: false,
      }),
    ).toBe("READY");
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: "PENDING",
        trustedIdentityPresent: false,
      }),
    ).toBe("READY");
  });

  it("does not treat cancelled/unconfirmed as Ready", () => {
    expect(
      deriveAcademicsHandoverWorkspaceStatus({
        confirmationStatus: "CANCELLED",
        mappingPresent: true,
        handoverStatus: null,
      }),
    ).toBe("EXCEPTIONS");
  });
});

describe("academics admissions handover UI contracts", () => {
  const workspace = readFileSync(
    path.resolve(
      process.cwd(),
      "src/components/academic/academics-admissions-handover-workspace.tsx",
    ),
    "utf8",
  );
  const nav = readFileSync(
    path.resolve(process.cwd(), "src/components/academic/students-section-nav.tsx"),
    "utf8",
  );
  const service = readFileSync(
    path.resolve(
      process.cwd(),
      "src/server/services/academic-mapping/admissions-handover.ts",
    ),
    "utf8",
  );

  it("exposes Students IA tabs List / Handover / Transfers / Import", () => {
    expect(nav).toContain("List Students");
    expect(nav).toContain("Confirmed Admissions Intake");
    expect(nav).toContain("Campus Transfers");
    expect(workspace).toContain("Fetch Confirmed Students");
    expect(nav).toContain("Import Students");
  });

  it("keeps Admissions fields read-only and offering mapping non-editable", () => {
    expect(workspace).toContain("Admission Details");
    expect(workspace).toContain("Academic allocation");
    expect(workspace).toContain("University is not set");
    expect(workspace).toContain("No student account is linked yet");
    expect(workspace).toContain(
      "Academics selects batch, semester, section and house during enrolment.",
    );
    expect(workspace).not.toContain("detail.mappingNote");
    expect(workspace).toContain('id="intake-semester"');
    expect(workspace).toContain('id="intake-batch"');
    expect(workspace).toContain('id="intake-section"');
  });

  it("uses Academics RPC bridge service rather than direct Admissions table queries", () => {
    expect(service).toContain("academics_list_admission_handovers");
    expect(service).toContain("academics_get_admission_handover");
    expect(service).toContain("academics_finalize_admission_student_handover");
    expect(service).toContain("requireAcademicAdmin");
    expect(service).not.toContain('.from("admission_student_handovers")');
    expect(service).not.toContain('.from("admission_applicants")');
  });

  it("denies Faculty Coordinator / Faculty style writes in service surface", () => {
    expect(service).not.toContain("requireAcademicRole([\"FACULTY\"");
    expect(service).not.toContain("FACULTY_COORDINATOR");
    expect(service).toContain("requireAcademicAdmin");
  });
});
