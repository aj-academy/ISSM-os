import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { DriveRoundCount } from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type {
  PlacementAssessmentListItem,
  PlacementSelectionStageListItem,
  PlacementSelectionStageType,
} from "@/types/placement";

const INTERVIEW_ROUND_TYPES = new Set(["TECHNICAL_ROUND", "HR_ROUND", "MANAGERIAL_ROUND"]);

export function OpenedRoundBar({
  driveId,
  stageId,
  stageName,
  stageType,
  studentCount,
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  stageId: string;
  stageName: string;
  stageType: PlacementSelectionStageType;
  studentCount: number;
  basePath?: string;
}) {
  const scheduleHref = INTERVIEW_ROUND_TYPES.has(stageType)
    ? `${basePath}/${driveId}/interviews?stageId=${stageId}`
    : null;
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <Link
          href={`${basePath}/${driveId}/selection-stages`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          Hiring Journey
        </Link>
        <h3 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">{stageName}</h3>
        <p className="text-xs text-[var(--issm-muted)]">{studentCount} Students</p>
      </div>
      {scheduleHref ? (
        <Link
          href={scheduleHref}
          className="inline-flex min-h-10 items-center text-sm font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
        >
          Schedule
        </Link>
      ) : null}
    </div>
  );
}

export function HiringJourneyBoard({
  driveId,
  assessments,
  stages,
  roundCounts,
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  assessments: PlacementAssessmentListItem[];
  stages: PlacementSelectionStageListItem[];
  roundCounts: Record<string, DriveRoundCount>;
  basePath?: string;
}) {
  const orderedStages = [...stages].sort((a, b) => a.sequence_no - b.sequence_no);
  const steps = [
    ...assessments.map((assessment) => ({
      key: `assessment-${assessment.id}`,
      name: assessment.name,
      detail: assessment.status === "RESULTS_PUBLISHED" ? "Results published" : "Open",
      href: `${basePath}/${driveId}/assessments`,
      scheduleHref: null as string | null,
    })),
    ...orderedStages.map((stage) => {
      const counts = roundCounts[stage.id];
      const detail = counts
        ? `${counts.students} Students · ${counts.progressed} Cleared`
        : "Open";
      return {
        key: stage.id,
        name: stage.display_name,
        detail,
        href: `${basePath}/${driveId}/selection-stages?stageId=${stage.id}`,
        scheduleHref: INTERVIEW_ROUND_TYPES.has(stage.stage_type)
          ? `${basePath}/${driveId}/interviews?stageId=${stage.id}`
          : null,
      };
    }),
    {
      key: "final-result",
      name: "Final Result",
      detail: "Open",
      href: `${basePath}/${driveId}/final-selection`,
      scheduleHref: null,
    },
  ];

  if (assessments.length === 0 && stages.length === 0) {
    return <p className="text-sm text-[var(--issm-muted)]">No rounds yet.</p>;
  }

  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li key={step.key} className="space-y-2">
          {index > 0 ? (
            <div className="flex pl-6" aria-hidden>
              <span className="block h-4 w-px bg-[var(--issm-line)]" />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--issm-line)] bg-white px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-[var(--issm-navy)]">{step.name}</p>
              <p className="text-xs text-[var(--issm-muted)]">{step.detail}</p>
            </div>
            <div className="flex gap-3">
              <Link
                href={step.href}
                className="inline-flex min-h-10 items-center text-sm font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
              >
                Open
              </Link>
              {step.scheduleHref ? (
                <Link
                  href={step.scheduleHref}
                  className="inline-flex min-h-10 items-center text-sm font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
                >
                  Schedule
                </Link>
              ) : null}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
