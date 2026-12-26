import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CLIENT_ACADEMIC_PROGRAMME_CODES,
  isProvenDummyProgrammeCode,
  isProvenDummyProgrammeName,
} from "@/lib/academic/client-programmes";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics final closure contracts", () => {
  it("keeps MBA/PGPM as the only client programme codes", () => {
    expect([...CLIENT_ACADEMIC_PROGRAMME_CODES]).toEqual(["MBA", "PGPM"]);
    expect(isProvenDummyProgrammeCode("TEST_PA")).toBe(true);
    expect(isProvenDummyProgrammeName("AAA")).toBe(true);
    expect(isProvenDummyProgrammeName("devtest")).toBe(true);
    expect(isProvenDummyProgrammeCode("MBA")).toBe(false);
  });

  it("pins Academics sidebar toggle to the top-right edge on desktop", () => {
    const css = read("src/app/globals.css");
    // Keep the toggle inside the sidebar shell (overflow:hidden) so it stays clickable.
    expect(css).toContain("right: 2px");
    expect(css).toMatch(/issm-academics-sidebar-toggle-row[\s\S]*?top:\s*14px/);
    expect(css).toContain(".issm-academics-sidebar-toggle");
  });

  it("keeps Staff Access, marks hub, specialization and Placement Data contracts", () => {
    expect(read("src/components/academic/academics-team-workspace.tsx")).toContain(
      "Invite Academic Coordinators and Faculty by email, then assign programme, academic year",
    );
    const hub = read("src/components/academic-marks/marks-hub-view.tsx");
    expect(hub).toContain("Internal");
    expect(hub).toContain("PGPM");
    expect(hub).toContain("MBA");
    expect(specializationAppliesForSemesterSequence(2)).toBe(false);
    expect(specializationAppliesForSemesterSequence(3)).toBe(true);
    expect(read("src/app/(protected)/academics/admin/placement-data/page.tsx")).toContain(
      "This page shows which student academic records are complete for Placement.",
    );
  });

  it("keeps Setup free of client-review cleanup messaging", () => {
    const workspace = read("src/components/academic/academic-workspace.tsx");
    expect(workspace).not.toContain("ArchiveDummyProgrammesButton");
    expect(workspace).not.toContain("Client review cleanup");
  });
});
