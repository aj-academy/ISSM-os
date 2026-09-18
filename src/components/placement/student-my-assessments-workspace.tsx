"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PLACEMENT_ASSESSMENT_OUTCOME_LABELS,
  PLACEMENT_ASSESSMENT_STATUS_LABELS,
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
    <div className="space-y-4">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Connect Supabase before students can view published assessment results.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load assessments</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No assessments yet</CardTitle>
            <CardDescription>
              Relevant drive assessments and published results for you will appear here.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {rows.map((row) => {
        const published = row.status === "RESULTS_PUBLISHED";
        return (
          <Card key={row.assessment_id}>
            <CardHeader>
              <CardTitle className="text-base">{row.name}</CardTitle>
              <CardDescription>
                {row.drive_code} — {row.drive_title}
                {row.company_name ? ` · ${row.company_name}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
              <Detail
                label="Type"
                value={PLACEMENT_ASSESSMENT_TYPE_LABELS[row.assessment_type] ?? row.assessment_type}
              />
              <Detail
                label="Status"
                value={PLACEMENT_ASSESSMENT_STATUS_LABELS[row.status] ?? row.status}
              />
              <Detail
                label="Outcome"
                value={
                  published
                    ? row.outcome
                      ? PLACEMENT_ASSESSMENT_OUTCOME_LABELS[row.outcome] ?? row.outcome
                      : "—"
                    : "Result Awaited"
                }
              />
              <Detail
                label="Score"
                value={published ? (row.score == null ? "—" : String(row.score)) : "Result Awaited"}
              />
              <Detail
                label="Scheduled"
                value={
                  row.scheduled_at ? new Date(row.scheduled_at).toLocaleString() : "—"
                }
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <p>{value}</p>
    </div>
  );
}
