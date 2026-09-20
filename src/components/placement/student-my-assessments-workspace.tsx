"use client";

import {
  PlacementAssessmentOutcomeBadge,
  PlacementAssessmentStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentMetaList,
  StudentPageIntro,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
  studentAssessmentOutcomeLabel,
} from "@/components/placement/student-journey";
import {
  PLACEMENT_ASSESSMENT_TYPE_LABELS,
  type PlacementStudentAssessmentItem,
} from "@/types/placement";

export function StudentMyAssessmentsWorkspace({
  rows,
  configured,
  loadError,
}: {
  rows: PlacementStudentAssessmentItem[];
  configured: boolean;
  loadError?: string;
}) {
  return (
    <StudentPaletteScope className="space-y-4">
      <div className="space-y-3">
        <StudentPageIntro>
          View your assessments and published results. Unpublished scores stay hidden until results
          are released.
        </StudentPageIntro>
        <StudentJourneyNav current="my-assessments" />
      </div>

      {!configured ? (
        <StudentEmptyCopy
          title="Database is not configured"
          description="Connect Supabase before students can view published assessment results."
        />
      ) : null}

      {configured && loadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Unable to load assessments</h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{loadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <StudentEmptyCopy
          title="You don't have any placement assessments yet."
          description="Assessments for drives you participate in will appear here."
        />
      ) : null}

      {rows.map((row) => {
        const published = row.status === "RESULTS_PUBLISHED";
        const outcomeLabel = studentAssessmentOutcomeLabel(published, row.outcome);
        return (
          <StudentSurface key={row.assessment_id} className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                {row.company_name ? (
                  <p className="text-xs font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                    {row.company_name}
                  </p>
                ) : null}
                <h2 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">{row.name}</h2>
                <p className="mt-0.5 text-xs text-[var(--issm-muted)]">
                  {[row.drive_title, row.drive_code].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <PlacementAssessmentStatusBadge status={row.status} />
                {published && row.outcome && row.outcome !== "RESULT_PENDING" ? (
                  <PlacementAssessmentOutcomeBadge outcome={row.outcome} />
                ) : (
                  <PlacementStatusBadge label={outcomeLabel} tone="info" />
                )}
              </div>
            </div>

            <StudentMetaList
              items={[
                {
                  label: "Assessment",
                  value: PLACEMENT_ASSESSMENT_TYPE_LABELS[row.assessment_type] ?? row.assessment_type,
                },
                { label: "Scheduled", value: formatStudentDateTime(row.scheduled_at) },
                { label: "Outcome", value: outcomeLabel },
                {
                  label: "Score",
                  value: published ? (row.score == null ? "—" : String(row.score)) : "Pending",
                },
              ]}
            />
          </StudentSurface>
        );
      })}
    </StudentPaletteScope>
  );
}
