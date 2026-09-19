"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  PlacementAssessmentOutcomeBadge,
  PlacementRegistrationStatusBadge,
  PlacementSelectionDecisionBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentPageIntro,
  StudentSurface,
  formatStudentDateTime,
  studentAssessmentOutcomeLabel,
} from "@/components/placement/student-journey";
import { Button } from "@/components/ui/button";
import {
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";
import type { PlacementStudentSummary } from "@/server/services/placement/dashboard-summary";
import {
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  selectionDecisionLabelForStage,
} from "@/types/placement";

export function StudentPlacementDashboard({ summary }: { summary: PlacementStudentSummary }) {
  const awaiting = summary.opportunities.filter((row) => !row.existing_response);
  const registered = summary.opportunities.filter((row) => row.existing_response === "REGISTERED");
  const pendingAssessments = summary.assessments.filter((row) => row.status !== "RESULTS_PUBLISHED");
  const latestSelection = [...summary.selection].reverse()[0] ?? null;
  const needsAttention = awaiting.length > 0 || pendingAssessments.length > 0;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <StudentPageIntro>
          Review open opportunities, respond to drives, and follow your assessments and selection
          progress in one place.
        </StudentPageIntro>
        <StudentJourneyNav />
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--issm-danger)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      <StudentSurface>
        <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Your status</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatusStat label="Awaiting response" value={summary.awaitingResponse} />
          <StatusStat label="Registered" value={summary.registered} />
          <StatusStat label="Assessments" value={summary.assessments.length} />
        </div>
        {needsAttention ? (
          <p className="mt-3 text-sm text-[var(--issm-navy)]">
            {awaiting.length > 0
              ? `${awaiting.length} drive${awaiting.length === 1 ? "" : "s"} need your response.`
              : `${pendingAssessments.length} assessment${pendingAssessments.length === 1 ? "" : "s"} are in progress.`}
          </p>
        ) : (
          <p className="mt-3 text-sm text-[var(--issm-muted)]">
            Nothing needs your attention right now.
          </p>
        )}
      </StudentSurface>

      <StudentSurface>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Opportunities</h2>
            <p className="mt-1 text-sm text-[var(--issm-muted)]">
              Open eligible drives waiting for a response.
            </p>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href={PLACEMENTS_MY_DRIVES}>View all drives</Link>
          </Button>
        </div>
        {awaiting.length === 0 ? (
          <div className="mt-4">
            <StudentEmptyCopy
              title="No placement opportunities are available for you right now."
              description="Eligible open drives will appear here when registration is open."
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--issm-line)]">
            {awaiting.slice(0, 4).map((row) => (
              <li key={row.drive_id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--issm-navy)]">{row.title}</p>
                  <p className="mt-0.5 text-xs text-[var(--issm-muted)]">
                    {row.company_name || "Company"} · {row.drive_code} · Deadline{" "}
                    {formatStudentDateTime(row.registration_deadline)}
                  </p>
                </div>
                <PlacementStatusBadge label="Eligible" tone="success" />
              </li>
            ))}
          </ul>
        )}
      </StudentSurface>

      <StudentSurface>
        <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Current activity</h2>
        <div className="mt-4 space-y-4">
          <ActivityBlock
            title="Registered drives"
            href={PLACEMENTS_MY_DRIVES}
            empty="You have not registered for a drive yet."
            items={registered.slice(0, 3).map((row) => (
              <li key={row.drive_id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 text-sm text-[var(--issm-navy)]">
                  {[row.company_name, row.title].filter(Boolean).join(" · ")}
                </span>
                <PlacementRegistrationStatusBadge status="REGISTERED" />
              </li>
            ))}
          />

          <ActivityBlock
            title="Assessments"
            href={PLACEMENTS_MY_ASSESSMENTS}
            empty="You don't have any placement assessments yet."
            items={summary.assessments.slice(0, 3).map((row) => {
              const published = row.status === "RESULTS_PUBLISHED";
              const outcomeLabel = studentAssessmentOutcomeLabel(published, row.outcome);
              return (
                <li key={row.assessment_id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-sm text-[var(--issm-navy)]">
                    {[row.company_name || row.drive_title, row.name].filter(Boolean).join(" · ")}
                  </span>
                  {published && row.outcome && row.outcome !== "RESULT_PENDING" ? (
                    <PlacementAssessmentOutcomeBadge outcome={row.outcome} />
                  ) : (
                    <PlacementStatusBadge label={outcomeLabel} tone="info" />
                  )}
                </li>
              );
            })}
          />

          <ActivityBlock
            title="Latest selection status"
            href={PLACEMENTS_MY_SELECTION_STATUS}
            empty="Your selection-stage updates will appear here when published."
            items={
              latestSelection
                ? [
                    <li
                      key={latestSelection.stage_id}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="min-w-0 text-sm text-[var(--issm-navy)]">
                        {[
                          latestSelection.company_name || latestSelection.drive_title,
                          latestSelection.display_name ||
                            PLACEMENT_SELECTION_STAGE_TYPE_LABELS[latestSelection.stage_type],
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {latestSelection.decision ? (
                        <PlacementSelectionDecisionBadge
                          decision={latestSelection.decision}
                          label={selectionDecisionLabelForStage(
                            latestSelection.stage_type,
                            latestSelection.decision,
                          )}
                        />
                      ) : (
                        <PlacementStatusBadge label="Pending" tone="info" />
                      )}
                    </li>,
                  ]
                : []
            }
          />
        </div>
      </StudentSurface>
    </div>
  );
}

function StatusStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold text-[var(--issm-navy)]">{value}</p>
    </div>
  );
}

function ActivityBlock({
  title,
  href,
  empty,
  items,
}: {
  title: string;
  href: string;
  empty: string;
  items: ReactNode[];
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          {title}
        </h3>
        <Link
          href={href}
          className="text-xs font-semibold text-[var(--issm-brand-dark)] hover:underline"
        >
          View
        </Link>
      </div>
      {items.length > 0 ? (
        <ul className="mt-2 space-y-2">{items}</ul>
      ) : (
        <p className="mt-2 text-sm text-[var(--issm-muted)]">{empty}</p>
      )}
    </div>
  );
}
