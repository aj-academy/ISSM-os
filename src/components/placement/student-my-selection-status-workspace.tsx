"use client";

import {
  PlacementSelectionDecisionBadge,
  PlacementSelectionStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentPageIntro,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import {
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  selectionDecisionLabelForStage,
  type PlacementStudentSelectionItem,
} from "@/types/placement";

function groupByDrive(rows: PlacementStudentSelectionItem[]) {
  const groups: Array<{
    driveId: string;
    driveCode: string;
    driveTitle: string;
    companyName: string;
    stages: PlacementStudentSelectionItem[];
  }> = [];
  const indexByDrive = new Map<string, number>();
  for (const row of rows) {
    const existing = indexByDrive.get(row.drive_id);
    if (existing == null) {
      indexByDrive.set(row.drive_id, groups.length);
      groups.push({
        driveId: row.drive_id,
        driveCode: row.drive_code,
        driveTitle: row.drive_title,
        companyName: row.company_name,
        stages: [row],
      });
    } else {
      groups[existing].stages.push(row);
    }
  }
  for (const group of groups) {
    group.stages.sort((a, b) => a.sequence_no - b.sequence_no);
  }
  return groups;
}

export function StudentMySelectionStatusWorkspace({
  rows,
  configured,
  loadError,
}: {
  rows: PlacementStudentSelectionItem[];
  configured: boolean;
  loadError?: string;
}) {
  const groups = groupByDrive(rows);

  return (
    <StudentPaletteScope className="space-y-4">
      <div className="space-y-3">
        <StudentPageIntro>
          Follow your published selection-stage progress for each drive. Unpublished outcomes stay
          pending until results are released.
        </StudentPageIntro>
        <StudentJourneyNav current="my-selection-status" />
      </div>

      {!configured ? (
        <StudentEmptyCopy
          title="Database is not configured"
          description="Connect Supabase before students can view published selection status."
        />
      ) : null}

      {configured && loadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">
            Unable to load selection status
          </h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{loadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <StudentEmptyCopy
          title="Your selection-stage updates will appear here when published."
          description="Stage outcomes are shown only after they are released for you."
        />
      ) : null}

      {groups.map((group) => (
        <StudentSurface key={group.driveId} className="space-y-4">
          <div>
            {group.companyName ? (
              <p className="text-xs font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                {group.companyName}
              </p>
            ) : null}
            <h2 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">
              {group.driveTitle || group.driveCode || "Placement drive"}
            </h2>
            {group.driveTitle && group.driveCode ? (
              <p className="mt-0.5 text-xs text-[var(--issm-muted)]">{group.driveCode}</p>
            ) : null}
          </div>

          <ol className="space-y-0">
            {group.stages.map((row, index) => {
              const published = row.status === "RESULTS_PUBLISHED" || row.status === "CLOSED";
              const decisionLabel = published
                ? row.decision
                  ? selectionDecisionLabelForStage(row.stage_type, row.decision)
                  : "Pending"
                : "Pending";
              const last = index === group.stages.length - 1;
              return (
                <li key={row.stage_id} className="flex gap-3">
                  <div className="flex w-4 shrink-0 flex-col items-center">
                    <span className="mt-1.5 h-2.5 w-2.5 rounded-full border border-[var(--issm-brand)] bg-[var(--issm-brand)]/20" />
                    {last ? null : (
                      <span className="w-px flex-1 bg-[var(--issm-line)]" aria-hidden />
                    )}
                  </div>
                  <div className={`min-w-0 flex-1 ${last ? "pb-0" : "pb-5"}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--issm-navy)]">
                          {row.display_name}
                        </p>
                        <p className="text-xs text-[var(--issm-muted)]">
                          {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[row.stage_type] ?? row.stage_type}
                          {row.scheduled_at
                            ? ` · ${formatStudentDateTime(row.scheduled_at)}`
                            : ""}
                          {row.venue ? ` · ${row.venue}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <PlacementSelectionStatusBadge status={row.status} />
                        {published && row.decision ? (
                          <PlacementSelectionDecisionBadge
                            decision={row.decision}
                            label={decisionLabel}
                          />
                        ) : (
                          <PlacementStatusBadge label="Pending" tone="info" />
                        )}
                      </div>
                    </div>
                    {row.stage_type === "GROUP_DISCUSSION" && row.gd_group_code ? (
                      <p className="mt-2 text-sm text-[var(--issm-navy)]">
                        GD group {row.gd_group_code}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </StudentSurface>
      ))}
    </StudentPaletteScope>
  );
}
