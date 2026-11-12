import { cn } from "@/lib/utils";

export type LifecycleStageState =
  | "completed"
  | "current"
  | "pending"
  | "blocked"
  | "not_required";

export type LifecycleStage = {
  id: string;
  label: string;
  state: LifecycleStageState;
  detail?: string;
};

const STATE_LABEL: Record<LifecycleStageState, string> = {
  completed: "Completed",
  current: "Current",
  pending: "Pending",
  blocked: "Blocked",
  not_required: "Not required",
};

const STATE_CLASS: Record<LifecycleStageState, string> = {
  completed: "border-[var(--issm-green)] bg-[var(--issm-green)] text-white",
  current: "border-[var(--issm-brand)] bg-[var(--issm-brand)] text-white",
  pending: "border-[var(--issm-line)] bg-white text-[var(--issm-muted)]",
  blocked: "border-[var(--issm-danger)] bg-[var(--issm-danger)]/10 text-[var(--issm-danger)]",
  not_required: "border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-muted)]",
};

const STAGE_TAB: Record<string, string> = {
  application: "overview",
  documents: "documents",
  eligibility: "eligibility",
  assessment: "assessment",
  interview: "interview",
  selection: "selection",
  offer: "offer",
  confirmation: "confirmation",
  handover: "handover",
  // College-facing business rounds
  APPLICATION: "overview",
  PRE_SCREENING: "documents",
  ROUND_1_MET: "assessment",
  ROUND_2_INTERVIEW: "interview",
  ROUND_3_COUNSELLING: "counselling",
  ROUND_4_FEES: "fees",
  ROUND_5_CONFIRMATION: "confirmation",
  CONFIRMED: "confirmation",
  HANDOVER: "handover",
};

export function AdmissionsLifecycleStepper({
  stages,
  className,
  onStageSelect,
  orientation = "horizontal",
}: {
  stages: LifecycleStage[];
  className?: string;
  /** When set, stages become buttons that navigate to the matching tab. */
  onStageSelect?: (tabId: string) => void;
  orientation?: "horizontal" | "vertical";
}) {
  const vertical = orientation === "vertical";

  return (
    <ol
      className={cn(
        vertical
          ? "m-0 flex w-full list-none flex-col gap-0 p-0"
          : "flex w-full min-w-0 max-w-full gap-2 overflow-x-auto pb-1 max-[1024px]:[contain:inline-size]",
        className,
      )}
      aria-label="Admission lifecycle"
    >
      {stages.map((stage, index) => {
        const tabId = STAGE_TAB[stage.id] ?? "overview";
        const body = vertical ? (
          <div className="flex gap-3">
            <div className="flex w-7 shrink-0 flex-col items-center">
              <span
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-bold",
                  STATE_CLASS[stage.state],
                )}
                aria-hidden
              >
                {stage.state === "completed" ? "✓" : index + 1}
              </span>
              {index < stages.length - 1 ? (
                <span
                  className={cn(
                    "mt-1 w-px flex-1 min-h-[1.25rem]",
                    stage.state === "completed" ? "bg-[var(--issm-green)]" : "bg-[var(--issm-line)]",
                  )}
                  aria-hidden
                />
              ) : null}
            </div>
            <div className="min-w-0 pb-3">
              <p className="m-0 text-[13px] font-bold text-[var(--issm-ink)]">{stage.label}</p>
              <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
                {STATE_LABEL[stage.state]}
                {stage.detail ? ` · ${stage.detail}` : ""}
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold",
                  STATE_CLASS[stage.state],
                )}
                aria-hidden
              >
                {stage.state === "completed" ? "✓" : index + 1}
              </span>
              {index < stages.length - 1 ? (
                <span
                  className={cn(
                    "h-px flex-1",
                    stage.state === "completed" ? "bg-[var(--issm-green)]" : "bg-[var(--issm-line)]",
                  )}
                  aria-hidden
                />
              ) : null}
            </div>
            <div>
              <p className="m-0 text-[11px] font-bold text-[var(--issm-ink)]">{stage.label}</p>
              <p className="m-0 text-[10px] text-[var(--issm-muted)]">
                {STATE_LABEL[stage.state]}
                {stage.detail ? ` · ${stage.detail}` : ""}
              </p>
            </div>
          </>
        );

        return (
          <li
            key={stage.id}
            className={
              vertical
                ? "list-none"
                : "flex min-w-[7.5rem] shrink-0 flex-col gap-1.5 sm:flex-1"
            }
          >
            {onStageSelect ? (
              <button
                type="button"
                className={cn(
                  "rounded-md text-left hover:bg-[var(--issm-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--issm-brand)]",
                  vertical ? "min-h-11 w-full px-1 py-0.5" : "min-h-11 p-0.5 min-[1025px]:min-h-0",
                )}
                onClick={() => onStageSelect(tabId)}
                aria-label={`${stage.label}: ${STATE_LABEL[stage.state]}. Open ${stage.label} stage.`}
              >
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ol>
  );
}
