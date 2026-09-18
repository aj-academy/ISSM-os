"use client";

import { useActionState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  registration_opens_at: string | null;
  registration_deadline: string | null;
  rule_version: number;
  existing_response: PlacementRegistrationStatus | null;
};

function formatWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function RespondButtons({ driveId }: { driveId: string }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      respondToPlacementDriveAction(formData),
    null,
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <form action={formAction}>
          <input type="hidden" name="driveId" value={driveId} />
          <input type="hidden" name="response" value="REGISTERED" />
          <Button type="submit" size="sm" disabled={pending}>
            Register
          </Button>
        </form>
        <form action={formAction}>
          <input type="hidden" name="driveId" value={driveId} />
          <input type="hidden" name="response" value="NOT_INTERESTED" />
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            Not interested
          </Button>
        </form>
      </div>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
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
    <div className="space-y-4">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Connect Supabase before students can respond to open placement drives.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load drives</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No placement drives available</CardTitle>
            <CardDescription>
              There are no open eligible drives for you right now. Check back when registration is
              open.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {rows.map((row) => {
        const responded = Boolean(row.existing_response);
        return (
          <Card key={row.drive_id}>
            <CardHeader>
              <CardTitle className="text-base">
                {row.drive_code} — {row.title}
              </CardTitle>
              <CardDescription>
                {row.company_name || "Company"} · Deadline {formatWhen(row.registration_deadline)}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-[var(--issm-muted)]">
                Opens {formatWhen(row.registration_opens_at)}
              </p>
              {responded ? (
                <p className="font-medium text-[var(--issm-navy)]">
                  Your response:{" "}
                  {PLACEMENT_REGISTRATION_STATUS_LABELS[row.existing_response!] ??
                    row.existing_response}
                </p>
              ) : (
                <RespondButtons driveId={row.drive_id} />
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
