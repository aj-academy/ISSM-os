import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CLIENT_PROGRAMMES_HELPER,
  isClientAcademicProgrammeCode,
  isProvenDummyProgrammeCode,
} from "@/lib/academic/client-programmes";
import {
  filterMarksByBucket,
  marksBucketForRow,
} from "@/lib/academic/marks-ui";
import {
  specializationAppliesForSemesterSequence,
  specializationHelperText,
} from "@/lib/academic/specialization-policy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics client-review readiness", () => {
  it("recognizes MBA/PGPM and proven dummy programme codes", () => {
    expect(isClientAcademicProgrammeCode("MBA")).toBe(true);
    expect(isClientAcademicProgrammeCode("PGPM")).toBe(true);
    expect(isProvenDummyProgrammeCode("TEST_PROGRAMME_A")).toBe(true);
    expect(isProvenDummyProgrammeCode("devtest")).toBe(true);
    expect(isProvenDummyProgrammeCode("AAA")).toBe(true);
    expect(isProvenDummyProgrammeCode("MBA")).toBe(false);
    expect(CLIENT_PROGRAMMES_HELPER).toContain("MBA and PGPM");
  });

  it("specialization applies only from semester 3", () => {
    expect(specializationAppliesForSemesterSequence(1)).toBe(false);
    expect(specializationAppliesForSemesterSequence(2)).toBe(false);
    expect(specializationAppliesForSemesterSequence(3)).toBe(true);
    expect(specializationHelperText(false)).toContain("Semesters 1–2");
  });

  it("marks hub exposes Internal / PGPM / MBA physical exam categories", () => {
    const hub = read("src/components/academic-marks/marks-hub-view.tsx");
    expect(hub).toContain("Internal");
    expect(hub).toContain("PGPM");
    expect(hub).toContain("MBA");
    expect(hub).toContain('aria-label="Marks category"');
    expect(
      marksBucketForRow({
        assessmentType: "INTERNAL_TEST",
        programmeCode: "MBA",
        programmeLabel: "MBA",
      }),
    ).toBe("internal");
    expect(
      marksBucketForRow({
        assessmentType: "INTERNAL_TEST",
        programmeCode: "PGPM",
        programmeLabel: "PGPM",
      }),
    ).toBe("pgpm");
    expect(
      filterMarksByBucket(
        [
          {
            id: "1",
            title: "MBA Semester Examination",
            assessmentType: "PROJECT",
            subjectLabel: "S",
            sectionLabel: "A",
            programmeLabel: "MBA",
            programmeCode: "MBA",
            batchLabel: "B",
            semesterLabel: "1",
            startsAt: "",
            maximumMarks: 10,
            marksStatus: null,
            resultsPublishedAt: null,
          },
        ],
        "mba",
      ),
    ).toHaveLength(1);
  });

  it("setup, access, timetable, placement and mapping UX copy are client friendly", () => {
    const setup = read("src/components/academic/academic-workspace.tsx");
    expect(setup).toContain("Academic Programmes");
    expect(setup).toContain("Applicable from Semester 3 onward");
    expect(setup).toContain("Specializations");

    const scopes = read("src/app/(protected)/academics/admin/scopes/page.tsx");
    const team = read("src/components/academic/academics-team-workspace.tsx");
    expect(scopes).toContain("AcademicsTeamWorkspace");
    expect(team).toContain("Staff Invitations");
    expect(team).toContain("Academic Coordinators");
    expect(scopes).not.toContain(".slice(0, 8)");

    const timetable = read("src/components/timetable/timetable-form.tsx");
    expect(timetable).toContain("Academic Year");
    expect(timetable).toContain("Section");
    expect(timetable).toContain("Subject & Faculty");
    expect(timetable).toContain("Derived:");
    expect(timetable).not.toContain("Step 1 of 6");

    const placement = read("src/app/(protected)/academics/admin/placement-data/page.tsx");
    expect(placement).toContain("Placement Data");
    expect(placement).toContain("This page shows which student academic records are complete for Placement.");
    const readiness = read("src/server/services/academic-mapping/placement-readiness.ts");
    expect(readiness).toContain("resolveActorCampusId");
    expect(readiness).toContain("current_campus_id");
    expect(readiness).not.toContain("ALU");
    expect(readiness).not.toContain("awarding_university");

    const mapping = read("src/components/academic-mapping/placement-form.tsx");
    expect(mapping).toContain("One faculty can teach multiple subjects");
    expect(mapping).toContain('type="checkbox"');
  });
});
