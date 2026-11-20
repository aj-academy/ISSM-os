"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PlacementConfirmActionButton } from "@/components/placement/placement-modal";
import { Button } from "@/components/ui/button";
import type { DriveRoundCount } from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { canTransitionSelectionStage } from "@/lib/placement/selection-lifecycle";
import {
  movePlacementSelectionStageAction,
  transitionPlacementSelectionStageAction,
} from "@/server/actions/placement";
import type {
  PlacementAssessmentListItem,
  PlacementSelectionStageListItem,
  PlacementSelectionStageType,
} from "@/types/placement";

export function OpenedRoundBar({
  driveId,
  stageId: _stageId,
  stageName,
  stageType: _stageType,
  available,
  entered,
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  stageId: string;
  stageName: string;
  stageType: PlacementSelectionStageType;
  available: number;
  entered: number;
  basePath?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <Link
          href={`${basePath}/${driveId}/selection-stages`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          Recruitment Stages
        </Link>
        <h3 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">{stageName}</h3>
        <p className="text-xs text-[var(--issm-muted)]">
          Available {available} · Entered {entered}
        </p>
      </div>
    </div>
  );
}

export function HiringJourneyBoard({
  driveId,
  assessments: _assessments,
  stages,
  roundCounts: _roundCounts,
  availability,
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  assessments: PlacementAssessmentListItem[];
  stages: PlacementSelectionStageListItem[];
  roundCounts: Record<string, DriveRoundCount>;
  availability: Record<string, { available: number; entered: number }>;
  basePath?: string;
}) {
  const orderedStages = [...stages]
    .filter((stage) => stage.status !== "CANCELLED")
    .sort((a, b) => a.sequence_no - b.sequence_no);
  const steps = [
    {
      key: "attendance",
      name: "Attendance",
      detail: "Participating students",
      href: `${basePath}/${driveId}/attendance`,
    },
    ...orderedStages.map((stage) => {
      const counts = availability[stage.id] ?? { available: 0, entered: 0 };
      return {
        key: stage.id,
        name: stage.display_name,
        detail: `Available ${counts.available} · Entered ${counts.entered}`,
        href: `${basePath}/${driveId}/selection-stages?stageId=${stage.id}`,
        stage,
      };
    }),
    {
      key: "final-result",
      name: "Final Result",
      detail: "Company decision",
      href: `${basePath}/${driveId}/final-selection`,
    },
  ];

  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {steps.map((step, index) => (
          <li key={step.key} className="relative">
            {index > 0 ? (
              <div className="absolute -top-2 left-5 h-2 w-px bg-[#E5E7EB]" aria-hidden />
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E5E7EB] bg-white px-4 py-3 shadow-[0_2px_8px_rgba(16,42,67,0.03)]">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F6F8FB] text-xs font-semibold tabular-nums text-[#173B67]">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#102A43]">{step.name}</p>
                  <p className="text-xs text-[var(--issm-muted)]">{step.detail}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {"stage" in step && step.stage.status === "DRAFT" ? (
                  <>
                    <form data-issm-confirm="save"
                      action={async (formData) => {
                        await movePlacementSelectionStageAction(formData);
                      }}
                    >
                      <input type="hidden" name="driveId" value={driveId} />
                      <input type="hidden" name="id" value={step.stage.id} />
                      <input type="hidden" name="direction" value="up" />
                      <Button type="submit" size="sm" variant="outline" disabled={index <= 1}>
                        Move up
                      </Button>
                    </form>
                    <form data-issm-confirm="save"
                      action={async (formData) => {
                        await movePlacementSelectionStageAction(formData);
                      }}
                    >
                      <input type="hidden" name="driveId" value={driveId} />
                      <input type="hidden" name="id" value={step.stage.id} />
                      <input type="hidden" name="direction" value="down" />
                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        disabled={index >= steps.length - 2}
                      >
                        Move down
                      </Button>
                    </form>
                  </>
                ) : null}
                {"stage" in step && canTransitionSelectionStage(step.stage.status, "CANCELLED") ? (
                  <PlacementConfirmActionButton
                    label="Remove"
                    title="Remove round?"
                    message="This removes the round from the company hiring process."
                    fields={{
                      driveId,
                      id: step.stage.id,
                      expectedStatus: step.stage.status,
                      nextStatus: "CANCELLED",
                      reason: "Removed from the company hiring process",
                    }}
                    action={transitionPlacementSelectionStageAction}
                    submitLabel="Remove"
                    triggerVariant="outline"
                  />
                ) : null}
                <Link
                  href={step.href}
                  className="inline-flex min-h-9 items-center rounded-[10px] bg-[#102A43] px-3 text-sm font-medium text-white hover:bg-[#173B67]"
                >
                  Open
                </Link>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
