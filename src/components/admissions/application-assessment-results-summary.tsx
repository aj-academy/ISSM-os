import Link from "next/link";
import { AdmissionsSectionCard, AdmissionsStatusBadge } from "@/components/admissions/ui";
import type { AdmissionsStatusTone } from "@/components/admissions/ui";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  ASSESSMENT_RESULT_OUTCOME_LABELS,
  type AssessmentMarkDisplay,
  type AssessmentResultEntry,
  type AssessmentResultOutcome,
  type AssessmentResultsSummary,
} from "@/lib/admissions/assessment-results-summary";

function toneForOutcome(outcome: AssessmentResultOutcome): AdmissionsStatusTone {
  if (outcome === "PASS") return "success";
  if (outcome === "FAIL" || outcome === "NO_SHOW" || outcome === "EXPIRED") return "danger";
  if (
    outcome === "PENDING_REVIEW" ||
    outcome === "PENDING" ||
    outcome === "SCORE_NOT_RECORDED" ||
    outcome === "IN_PROGRESS"
  ) {
    return "warning";
  }
  return "neutral";
}

function formatWhen(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatDisplayDateTime(date);
}

function MarksLine({
  marks,
  outcome,
}: {
  marks: AssessmentMarkDisplay;
  outcome: AssessmentResultOutcome;
}) {
  if (marks.kind === "marks") {
    return (
      <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]" data-marks="official">
        {marks.obtained} / {marks.maximum ?? "—"}
        {marks.percentage != null ? <span> · {marks.percentage}%</span> : null}
      </p>
    );
  }
  if (marks.kind === "withheld") {
    return (
      <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]" data-marks="withheld">
        Not recorded
      </p>
    );
  }
  return (
    <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]" data-marks="none">
      {outcome === "NOT_REQUIRED"
        ? "MET not required"
        : outcome === "SKIPPED_WITH_REASON"
          ? "Skipped with reason"
          : outcome === "NOT_ATTEMPTED"
            ? "Not attempted"
            : "Not yet submitted"}
    </p>
  );
}

function ResultCard({ entry, eyebrow }: { entry: AssessmentResultEntry; eyebrow: string }) {
  const when = formatWhen(entry.recordedAt);
  return (
    <article
      className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2.5"
      data-result-key={entry.key}
      data-outcome={entry.outcome}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            {eyebrow}
          </p>
          <p className="m-0 truncate text-sm font-semibold text-[var(--issm-navy)]">{entry.title}</p>
        </div>
        <AdmissionsStatusBadge
          label={ASSESSMENT_RESULT_OUTCOME_LABELS[entry.outcome]}
          tone={toneForOutcome(entry.outcome)}
        />
      </div>
      <div className="mt-2">
        <MarksLine marks={entry.marks} outcome={entry.outcome} />
      </div>
      <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
        {entry.attemptNumber != null ? `Attempt ${entry.attemptNumber}` : "No attempt"}
        {entry.historyCount > 1 ? ` · ${entry.historyCount} in history` : ""}
        {when && entry.recordedLabel ? ` · ${entry.recordedLabel} ${when}` : ""}
      </p>
    </article>
  );
}

export function ApplicationAssessmentResultsSummary({
  summary,
  onViewDetails,
  assignCounsellorHref,
}: {
  summary: AssessmentResultsSummary;
  /** Prefer contextual drawer when provided; falls back to assessment tab link. */
  onViewDetails?: () => void;
  /**
   * Existing lead profile route for authorised counsellor assignment.
   * Never auto-assigns; staff must complete assignment in the lead workspace.
   */
  assignCounsellorHref?: string | null;
}) {
  if (!summary.visible || !summary.met) return null;
  return (
    <AdmissionsSectionCard
      title="Assessment results"
      actions={
        onViewDetails ? (
          <button
            type="button"
            onClick={onViewDetails}
            className="text-xs font-semibold text-[var(--issm-navy)] underline"
          >
            View details
          </button>
        ) : (
          <Link
            href="?tab=assessment"
            className="text-xs font-semibold text-[var(--issm-navy)] underline"
          >
            View details
          </Link>
        )
      }
    >
      {summary.r1Waiver ? (
        <p
          className="m-0 mb-3 rounded-md border border-dashed border-[var(--issm-navy)]/40 bg-[var(--issm-surface-muted)] px-3 py-2 text-xs text-[var(--issm-navy)]"
          data-r1-waiver="true"
        >
          Skipped with reason — R1 waived separately. This waiver does not change the assessment
          result.
          {summary.r1Waiver.reason ? ` ${summary.r1Waiver.reason}` : ""}
        </p>
      ) : null}
      <div
        className="grid grid-cols-1 gap-2 md:grid-cols-2"
        data-assessment-results-summary
        data-layout="stacked-mobile"
        data-met-official-ready={summary.metOfficialReady ? "true" : "false"}
      >
        <div className="space-y-2">
          <ResultCard entry={summary.met} eyebrow="Online MET · latest" />
          {summary.metBest ? (
            <ResultCard entry={summary.metBest} eyebrow="Online MET · best official" />
          ) : null}
        </div>
        <div className="space-y-2" data-programme-count={summary.programmes.length}>
          {summary.programmes.length === 0 ? (
            <article className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2.5">
              <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Programme assessment
              </p>
              <p className="m-0 mt-1 text-sm text-[var(--issm-ink)]">
                No required programme assessment.
              </p>
            </article>
          ) : (
            summary.programmes.map((entry) => (
              <ResultCard key={entry.key} entry={entry} eyebrow="Programme assessment" />
            ))
          )}
        </div>
      </div>
      {summary.metOfficialReady && assignCounsellorHref ? (
        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] px-3 py-2"
          data-assign-counsellor-cta="true"
        >
          <p className="m-0 text-xs text-[var(--issm-muted)]">
            Official MET marks are ready. Assign a counsellor only when authorised — this never
            auto-assigns.
          </p>
          <Link
            href={assignCounsellorHref}
            className="text-xs font-semibold text-[var(--issm-navy)] underline"
          >
            Assign counsellor
          </Link>
        </div>
      ) : null}
    </AdmissionsSectionCard>
  );
}
