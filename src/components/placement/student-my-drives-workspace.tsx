"use client";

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
  StudentPageIntro,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import { Button } from "@/components/ui/button";
import {
  respondToPlacementDriveAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_REGISTRATION_STATUS_LABELS,
  type PlacementRegistrationStatus,
} from "@/types/placement";

export type StudentDriveCard = {
  drive_id: string;
  drive_code: string;
  title: string;
  company_name: string;
  status?: "OPEN";
  registration_opens_at: string | null;
  registration_deadline: string | null;
  drive_start_at?: string | null;
  rule_version: number;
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
          Register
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
        title="Register for this drive?"
        description="You can respond only once. This will record you as registered for the drive."
        confirmLabel="Register"
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => submit("REGISTERED")}
      />
      <StudentConfirmDialog
        open={confirm === "NOT_INTERESTED"}
        title="Mark as not interested?"
        description="You can respond only once. This drive will no longer be available to register."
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
        <StudentPageIntro>
          Register or mark not interested for open drives you are eligible for. You can respond once
          per drive.
        </StudentPageIntro>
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
          title="No placement opportunities are available for you right now."
          description="Eligible open drives will appear here when registration is open."
        />
      ) : null}

      {rows.map((row) => {
        const responded = Boolean(row.existing_response);
        return (
          <StudentSurface key={row.drive_id} className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                {row.company_name ? (
                  <p className="text-xs font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                    {row.company_name}
                  </p>
                ) : null}
                <h2 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">{row.title}</h2>
                <p className="mt-0.5 text-xs text-[var(--issm-muted)]">{row.drive_code}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <PlacementStatusBadge label="Eligible" tone="success" />
                <PlacementDriveStatusBadge status={row.status ?? "OPEN"} />
                {row.existing_response ? (
                  <PlacementRegistrationStatusBadge status={row.existing_response} />
                ) : (
                  <PlacementStatusBadge label="Response pending" tone="info" />
                )}
              </div>
            </div>

            <StudentMetaList
              items={[
                { label: "Registration deadline", value: formatStudentDateTime(row.registration_deadline) },
                { label: "Registration opens", value: formatStudentDateTime(row.registration_opens_at) },
                { label: "Drive date", value: formatStudentDateTime(row.drive_start_at ?? null) },
                {
                  label: "Registration status",
                  value: row.existing_response
                    ? PLACEMENT_REGISTRATION_STATUS_LABELS[row.existing_response]
                    : "Not registered",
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
