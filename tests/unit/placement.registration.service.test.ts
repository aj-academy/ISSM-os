import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/registrations.ts");
const actions = read("src/server/actions/placement.ts");
const studentDashboard = read("src/app/(protected)/student/page.tsx");

describe("placement registration service contracts", () => {
  const respondService = service.slice(
    service.indexOf("export async function respondToPlacementDrive"),
    service.indexOf("export async function listStudentEligibleOpenDrives"),
  );

  it("uses student session auth and rejects service-role shortcuts", () => {
    expect(respondService).toContain('requireRole(["STUDENT"])');
    expect(respondService).toContain("assertCanRespondToPlacementDrive");
    expect(respondService).toContain("createAuthenticatedServerClient");
    expect(respondService).toContain('rpc("respond_to_placement_drive"');
    expect(respondService).not.toContain("createServiceRoleClient");
    expect(respondService).not.toMatch(/\.insert\(/);
    expect(respondService).not.toMatch(/\.update\(/);
    expect(respondService).not.toMatch(/\.delete\(/);
  });

  it("calls the registration RPC with only drive id and response", () => {
    expect(respondService).toContain("p_drive_id: parsed.data.driveId");
    expect(respondService).toContain("p_response: parsed.data.response");
    expect(respondService).not.toContain("p_student_id");
    expect(respondService).not.toContain("p_institution_id");
    expect(actions).toContain("respondToPlacementDriveAction");
    const respondStart = actions.indexOf("respondToPlacementDriveAction");
    const respondEnd = actions.indexOf("\nexport async function", respondStart + 1);
    const respondAction = actions.slice(
      respondStart,
      respondEnd === -1 ? undefined : respondEnd,
    );
    expect(respondAction).not.toContain("studentId");
    expect(respondAction).not.toContain("institutionId");
  });

  it("prepares student backend reads without a student dashboard", () => {
    expect(service).toContain("listStudentEligibleOpenDrives");
    expect(service).toContain("getStudentPlacementRegistration");
    expect(studentDashboard).not.toContain("placement_registrations");
    expect(studentDashboard).not.toContain("respondToPlacementDrive");
  });

  it("provides super admin registration reads with pagination", () => {
    expect(service).toContain("listPlacementRegistrations");
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("registrationListOffset");
    expect(service).toContain('.eq("institution_id", session.user.institution_id)');
  });

  it("maps registration domain errors safely", () => {
    expect(service).toContain("PLACEMENT_REGISTRATION_ALREADY_RESPONDED");
    expect(service).toContain("PLACEMENT_REGISTRATION_NOT_ELIGIBLE");
    expect(service).toContain("PLACEMENT_REGISTRATION_ELIGIBILITY_STALE");
    expect(service).toContain("PLACEMENT_REGISTRATION_DRIVE_NOT_OPEN");
  });
});
