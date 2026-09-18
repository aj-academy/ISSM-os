"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  selectionDecisionLabelForStage,
  type PlacementStudentSelectionItem,
} from "@/types/placement";

export function StudentMySelectionStatusWorkspace({
  rows,
  configured,
  loadError,
}: {
  rows: PlacementStudentSelectionItem[];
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
              Connect Supabase before students can view published selection status.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load selection status</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No selection stages yet</CardTitle>
            <CardDescription>
              Your shortlist / GD / round outcomes will appear here after publication.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {rows.map((row) => {
        const published = row.status === "RESULTS_PUBLISHED" || row.status === "CLOSED";
        return (
          <Card key={row.stage_id}>
            <CardHeader>
              <CardTitle className="text-base">{row.display_name}</CardTitle>
              <CardDescription>
                {row.drive_code} — {row.drive_title}
                {row.company_name ? ` · ${row.company_name}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
              <Detail
                label="Stage type"
                value={PLACEMENT_SELECTION_STAGE_TYPE_LABELS[row.stage_type] ?? row.stage_type}
              />
              <Detail
                label="Status"
                value={PLACEMENT_SELECTION_STAGE_STATUS_LABELS[row.status] ?? row.status}
              />
              <Detail
                label="Outcome"
                value={
                  published
                    ? row.decision
                      ? selectionDecisionLabelForStage(row.stage_type, row.decision)
                      : "—"
                    : "Result Awaited"
                }
              />
              <Detail
                label="Scheduled"
                value={row.scheduled_at ? new Date(row.scheduled_at).toLocaleString() : "—"}
              />
              <Detail label="Venue" value={row.venue ?? "—"} />
              <Detail label="Sequence" value={String(row.sequence_no)} />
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
