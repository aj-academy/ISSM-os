"use client";

import { Briefcase, CalendarDays, MapPin } from "lucide-react";
import { useActionState, useState } from "react";
import {
  PlacementDriveStatusBadge,
  PlacementRegistrationStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  StudentConfirmDialog,
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentMetaList,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { Button } from "@/components/ui/button";
import {
  respondToPlacementDriveAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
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

function DriveActions({ driveId }: { driveId: string }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      respondToPlacementDriveAction(formData),
    null,
  );
  const [confirm, setConfirm] = useState<"REGISTERED" | "NOT_INTERESTED" | null>(null);

  function submit(response: "REGISTERED" | "NOT_INTERESTED") {
    const formData = new FormData();
    formData.set("driveId", driveId);
    formData.set("response", response);
    formAction(formData);
    setConfirm(null);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => setConfirm("REGISTERED")}>
          Apply
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => setConfirm("NOT_INTERESTED")}
        >
          Not interested
        </Button>
      </div>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <StudentConfirmDialog
        open={confirm === "REGISTERED"}
        title="Apply for this drive?"
        description="Apply."
        confirmLabel="Apply"
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => submit("REGISTERED")}
      />
      <StudentConfirmDialog
        open={confirm === "NOT_INTERESTED"}
        title="Mark as not interested?"
        description="Not interested."
        confirmLabel="Not interested"
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => submit("NOT_INTERESTED")}
      />
    </div>
  );
}

export function StudentMyDrivesWorkspace({
  rows,
  configured,
  loadError,
}: {
  rows: StudentDriveCard[];
  configured: boolean;
  loadError?: string;
}) {
  return (
    <StudentPaletteScope className="space-y-4">
      <div className="space-y-3">
        <StudentJourneyNav current="my-drives" />
      </div>

      {!configured ? (
        <StudentEmptyCopy
          title="Database is not configured"
          description="Connect Supabase before students can respond to open placement drives."
        />
      ) : null}

      {configured && loadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Unable to load drives</h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{loadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <StudentEmptyCopy
          title="No opportunities."
          description=""
        />
      ) : null}

      {rows.map((row) => {
        const responded = Boolean(row.existing_response);
        return (
          <StudentSurface key={row.drive_id} className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                {row.company_name ? (
                  <h2 className="text-base font-semibold text-[var(--issm-navy)]">
                    {placementReadableLabel(row.company_name)}
                  </h2>
                ) : (
                  <h2 className="text-base font-semibold text-[var(--issm-navy)]">
                    {placementReadableLabel(row.title)}
                  </h2>
                )}
                {row.job_role ? (
                  <p className="mt-0.5 text-sm text-[var(--issm-navy)]">
                    {placementReadableLabel(row.job_role)}
                  </p>
                ) : null}
                {row.company_name && row.title && row.title !== row.job_role ? (
                  <p className="mt-0.5 text-xs text-[var(--issm-muted)]">
                    {placementReadableLabel(row.title)}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {row.is_eligible ? <PlacementStatusBadge label="Eligible" tone="success" /> : null}
                <PlacementDriveStatusBadge status={row.status ?? "OPEN"} />
                {row.existing_response === "REGISTERED" ? (
                  <PlacementStatusBadge label="Applied" tone="success" />
                ) : row.existing_response ? (
                  <PlacementRegistrationStatusBadge status={row.existing_response} />
                ) : (
                  <PlacementStatusBadge label="Response pending" tone="info" />
                )}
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
                  label: "Drive date",
                  value: formatStudentDateTime(row.drive_start_at ?? null),
                  icon: CalendarDays,
                },
                {
                  label: "Registration deadline",
                  value: formatStudentDateTime(row.registration_deadline),
                  icon: CalendarDays,
                },
              ]}
            />

            {responded ? null : <DriveActions driveId={row.drive_id} />}
          </StudentSurface>
        );
      })}
    </StudentPaletteScope>
  );
}
