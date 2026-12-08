import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { admissionsApplicationsListQuerySchema } from "@/lib/validation/admissions";
import {
  applicationsHrefForBusinessRound,
  applicationsHrefForReachedRound,
  buildBusinessFunnelStages,
  countBusinessFunnelFromSnapshots,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function snap(overrides: Partial<BusinessJourneySnapshot> = {}): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "COMPLETE",
    eligibilityStatus: "ELIGIBLE",
    assessmentState: "completed",
    interviewState: "completed",
    counsellorDiscussionStatus: "COMPLETED",
    selectionDecision: "SELECTED",
    feeDiscussionStatus: "COMPLETED",
    offerStatus: "ACCEPTED",
    confirmationStatus: "CONFIRMED",
    handoverStatus: null,
    ...overrides,
  };
}

describe("applications operations query / funnel contracts", () => {
  it("parses reachedRound separately from businessRound", () => {
    const parsed = admissionsApplicationsListQuerySchema.parse({
      businessRound: "ROUND_3_COUNSELLING",
      reachedRound: "ROUND_1_MET",
      cycleId: "11111111-1111-4111-8111-111111111111",
      offeringId: "22222222-2222-4222-8222-222222222222",
    });
    expect(parsed.businessRound).toBe("ROUND_3_COUNSELLING");
    expect(parsed.reachedRound).toBe("ROUND_1_MET");
    expect(parsed.cycleId).toBe("11111111-1111-4111-8111-111111111111");
    expect(parsed.offeringId).toBe("22222222-2222-4222-8222-222222222222");
  });

  it("builds distinct current vs reached hrefs and includes scope", () => {
    const scope = { cycleId: "11111111-1111-4111-8111-111111111111" };
    expect(applicationsHrefForBusinessRound("ROUND_3_COUNSELLING", scope)).toContain(
      "businessRound=ROUND_3_COUNSELLING",
    );
    expect(applicationsHrefForBusinessRound("ROUND_3_COUNSELLING", scope)).not.toContain(
      "reachedRound=",
    );
    expect(applicationsHrefForReachedRound("ROUND_3_COUNSELLING", scope)).toContain(
      "reachedRound=ROUND_3_COUNSELLING",
    );
    expect(applicationsHrefForReachedRound("ROUND_3_COUNSELLING", scope)).toContain(
      "cycleId=11111111-1111-4111-8111-111111111111",
    );
  });

  it("includes Confirmed as terminal funnel node for reached counts", () => {
    const funnel = countBusinessFunnelFromSnapshots([
      snap(),
      snap({
        confirmationStatus: null,
        offerStatus: "ACCEPTED",
        feeDiscussionStatus: "COMPLETED",
      }),
    ]);
    expect(funnel.applications).toBe(2);
    expect(funnel.CONFIRMED).toBe(1);
    const stages = buildBusinessFunnelStages(funnel, { programmeId: "p" });
    expect(stages.at(-1)?.key).toBe("CONFIRMED");
    expect(stages.at(-1)?.href).toContain("reachedRound=CONFIRMED");
  });

  it("applications workspace no longer permanently mounts intake cards or technical KPI strip", () => {
    const workspace = read("src/components/admissions/applications-workspace.tsx");
    expect(workspace).toContain("Reached funnel");
    expect(workspace).toContain("Current workload");
    expect(workspace).toContain("Intake");
    expect(workspace).toContain("Filters");
    expect(workspace).toContain('label: "Active"');
    expect(workspace).toContain("applications-insights-toggle");
    expect(workspace).not.toContain("External website");
    expect(workspace).not.toContain("Documents Pending");
    expect(workspace).not.toContain("getApplicationsCommandMetrics");
    expect(workspace).toContain("reachedRound");
    expect(workspace).toContain("AdmissionsDrawer");
  });

  it("snapshot loader joins offering MET / interview requirements", () => {
    const source = read("src/server/services/admissions/business-journey-snapshots.ts");
    expect(source).toContain("admission_program_assessments");
    expect(source).toContain("requirement_level");
    expect(source).toContain("admission_interview_rounds");
    expect(source).toContain("is_required");
    expect(source).toContain("resolveBatchAssessmentState");
    expect(source).toContain("resolveBatchInterviewState");
    expect(source).toContain("offeringId");
  });
});
