"use client";

import Link from "next/link";
import { Briefcase, CalendarDays, MapPin } from "lucide-react";
import {
  PlacementDriveStatusBadge,
  PlacementRegistrationStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentMetaList,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { PLACEMENTS_MY_DRIVES } from "@/lib/placement/paths";
import { Button } from "@/components/ui/button";
import {
  PLACEMENT_WORK_MODE_LABELS,
  type PlacementRegistrationStatus,
  type PlacementWorkMode,
} from "@/types/placement";

export type StudentDriveCard = {
  drive_id: string;
  drive_code: string;
  title: string;
  company_name: string;
  job_role?: string;
  job_location?: string;
  work_mode?: string;
  status?: "OPEN";
  registration_opens_at: string | null;
  registration_deadline: string | null;
  drive_start_at?: string | null;
  rule_version: number;
  is_eligible: boolean;
  existing_response: PlacementRegistrationStatus | null;
};

export function StudentMyDrivesWorkspace({
  rows,
  configured,
  loadError,
  identityNotice,
}: {
  rows: StudentDriveCard[];
  configured: boolean;
  loadError?: string;
  identityNotice?: string | null;
}) {
  return (
    <StudentPaletteScope className="space-y-4">
      <div className="space-y-3">
        <StudentJourneyNav current="my-drives" />
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--student-navy)]">
            Opportunities
          </h1>
          {configured && !loadError ? (
            <p className="mt-0.5 text-sm text-[var(--student-muted)]">
              {rows.length} open {rows.length === 1 ? "opportunity" : "opportunities"}
            </p>
          ) : null}
        </div>
      </div>

      {!configured ? (
        <StudentEmptyCopy
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}

      {configured && loadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Unable to load drives</h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]" role="alert">{loadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && identityNotice ? (
        <StudentSurface>
          <p className="text-sm text-[var(--student-muted)]">{identityNotice}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <StudentEmptyCopy
          title="No opportunities right now"
          description="New opportunities will appear here when they open."
        />
      ) : null}

      <div className="grid gap-3">
        {rows.map((row) => {
          return (
            <StudentSurface
              key={row.drive_id}
              className="space-y-4 transition-colors hover:border-[var(--student-blue)]/35"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--student-muted)]">
                    Opportunity
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold text-[var(--student-navy)]">
                    {placementReadableLabel(row.company_name || row.title)}
                  </h2>
                  {row.job_role ? (
                    <p className="mt-0.5 text-sm font-medium text-[var(--student-blue)]">
                      {placementReadableLabel(row.job_role)}
                    </p>
                  ) : null}
                  {row.company_name && row.title && row.title !== row.job_role ? (
                    <p className="mt-0.5 text-xs text-[var(--student-muted)]">
                      {placementReadableLabel(row.title)}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {row.is_eligible ? (
                    <PlacementStatusBadge label="Eligible" tone="success" />
                  ) : null}
                  <PlacementDriveStatusBadge status={row.status ?? "OPEN"} />
                  {row.existing_response === "REGISTERED" ? (
                    <PlacementStatusBadge label="Applied" tone="success" />
                  ) : row.existing_response ? (
                    <PlacementRegistrationStatusBadge status={row.existing_response} />
                  ) : null}
                </div>
              </div>

              <StudentMetaList
                items={[
                  { label: "Location", value: row.job_location || "—", icon: MapPin },
                  {
                    label: "Work mode",
                    value:
                      row.work_mode && row.work_mode in PLACEMENT_WORK_MODE_LABELS
                        ? PLACEMENT_WORK_MODE_LABELS[row.work_mode as PlacementWorkMode]
                        : row.work_mode || "—",
                    icon: Briefcase,
                  },
                  {
                    label: "Deadline",
                    value: formatStudentDateTime(row.registration_deadline),
                    icon: CalendarDays,
                  },
                  {
                    label: "Drive date",
                    value: formatStudentDateTime(row.drive_start_at ?? null),
                    icon: CalendarDays,
                  },
                ]}
              />

              <div className="flex flex-wrap gap-2 border-t border-[var(--student-border)] pt-3">
                <Button asChild size="sm">
                  <Link href={`${PLACEMENTS_MY_DRIVES}/${row.drive_id}`}>View Opportunity</Link>
                </Button>
              </div>
            </StudentSurface>
          );
        })}
      </div>
    </StudentPaletteScope>
  );
}
