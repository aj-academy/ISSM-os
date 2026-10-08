import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement students participation selection", () => {
  const panel = read("src/components/placement/drive-students-panel.tsx");
  const action = read("src/server/actions/placement.ts");
  const service = read("src/server/services/placement/candidate-pool.ts");

  it("exposes a Select All header checkbox for eligible candidates on the current page", () => {
    expect(panel).toContain('aria-label="Select all eligible candidates on this page"');
    expect(panel).toContain("indeterminate");
    expect(panel).toContain("toggleSelectAll");
    expect(panel).toContain("allEligibleSelected");
    expect(panel).toContain("Mark Participating (${selectedEligibleCount})");
    expect(panel).toContain("canMarkParticipating");
    expect(panel).toContain('driveStatus === "OPEN"');
  });

  it("clears selection when the drive changes and excludes non-candidates from bulk", () => {
    expect(panel).toContain("selection.driveId === driveId");
    expect(panel).toContain("picked.filter((id) => candidateIds.includes(id))");
    expect(panel).toContain('driveRosterStatus(row) === "Candidate"');
  });

  it("reports partial participation failures without claiming full success", () => {
    expect(action).toContain("Successfully marked:");
    expect(action).toContain("Failed:");
    expect(action).toContain("failedIds");
    expect(action).toContain("Student is participating.");
    expect(action).not.toMatch(
      /for \(const studentId of studentIds\) \{[\s\S]*throw error;[\s\S]*Selected students are participating/,
    );
  });

  it("maps missing participant identity without auto-including candidates", () => {
    expect(service).toContain("PLACEMENT_PARTICIPANT_NOT_FOUND");
    expect(service).toContain("Student was not found.");
    expect(service).toContain("Student is not in the candidate pool.");
    const participateFn = service.slice(
      service.indexOf("export async function addPlacementDriveParticipant"),
      service.indexOf("export type PlacementAcademicStudentHit"),
    );
    expect(participateFn).toContain("add_placement_drive_participant");
    expect(participateFn).not.toContain("includePlacementCandidate");
    expect(participateFn).not.toContain("listPlacementCandidatePool");
  });

  it("refreshes the students roster after participation success or failure", () => {
    expect(action).toContain("saved + already + failed > 0");
    expect(panel).toContain("router.refresh()");
    expect(panel).toContain("failedIds.length > 0");
  });
});
