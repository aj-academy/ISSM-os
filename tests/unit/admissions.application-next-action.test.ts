import { describe, expect, it } from "vitest";
import {
  blockersFromStages,
  currentStageFromStages,
  listStagePresentation,
  nextActionFromStages,
} from "@/lib/admissions/application-next-action";
import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";

describe("application next-action presentation", () => {
  it("prefers blocked stages for next action", () => {
    const stages: LifecycleStage[] = [
      { id: "application", label: "Application", state: "completed" },
      { id: "documents", label: "Documents", state: "blocked", detail: "1 rejected" },
      { id: "eligibility", label: "Eligibility", state: "pending" },
    ];
    const next = nextActionFromStages(stages);
    expect(next.tabId).toBe("documents");
    expect(next.tone).toBe("danger");
    expect(next.label).toContain("Documents");
    expect(blockersFromStages(stages)).toEqual(["Documents: 1 rejected"]);
    expect(currentStageFromStages(stages)?.id).toBe("documents");
  });

  it("skips not_required when choosing next action", () => {
    const stages: LifecycleStage[] = [
      { id: "application", label: "Application", state: "completed" },
      { id: "documents", label: "Documents", state: "completed" },
      { id: "eligibility", label: "Eligibility", state: "completed" },
      { id: "assessment", label: "MET", state: "not_required", detail: "Not required" },
      { id: "interview", label: "PI", state: "current" },
    ];
    const next = nextActionFromStages(stages);
    expect(next.tabId).toBe("interview");
    expect(next.label).toContain("interview");
  });

  it("maps list status presentation without inventing journey depth", () => {
    expect(listStagePresentation("DRAFT")).toEqual({
      currentStage: "Application",
      nextAction: "Complete application",
    });
    expect(listStagePresentation("SUBMITTED").currentStage).toBe("In process");
    expect(listStagePresentation("CANCELLED").nextAction).toBe("—");
  });

  it("surfaces last completed stage when the journey is finished", () => {
    const stages: LifecycleStage[] = [
      { id: "application", label: "Application", state: "completed" },
      { id: "documents", label: "Documents", state: "completed" },
      { id: "handover", label: "Student Handover", state: "completed" },
    ];
    expect(currentStageFromStages(stages)?.id).toBe("handover");
    expect(nextActionFromStages(stages).label).toMatch(/complete|Completed/i);
  });
});
