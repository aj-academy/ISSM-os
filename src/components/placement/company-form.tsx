"use client";

import { Field, TextField } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import type { PlacementCompanyActionResult } from "@/server/actions/placement";
import { PLACEMENT_COMPANY_STATUS_LABELS, PLACEMENT_COMPANY_STATUSES } from "@/types/placement";

export function CompanyForm({
  defaults,
  result,
  pending,
}: {
  defaults?: Record<string, string>;
  result: PlacementCompanyActionResult | null;
  pending: boolean;
}) {
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField
        name="companyCode"
        label="Company code"
        defaultValue={defaults?.companyCode}
        error={errors?.companyCode}
      />
      <TextField
        name="companyName"
        label="Company name"
        defaultValue={defaults?.companyName}
        error={errors?.companyName}
      />
      <TextField
        name="industry"
        label="Industry (optional)"
        defaultValue={defaults?.industry}
        error={errors?.industry}
      />
      <TextField
        name="website"
        label="Website (optional)"
        type="url"
        defaultValue={defaults?.website}
        error={errors?.website}
      />
      <Field name="status" label="Status" error={errors?.status}>
        <select
          id="status"
          name="status"
          defaultValue={defaults?.status ?? "ACTIVE"}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {PLACEMENT_COMPANY_STATUSES.map((status) => (
            <option key={status} value={status}>
              {PLACEMENT_COMPANY_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2 rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
        Contact details and internal notes are Placement/Admin-private. They are not shown to students.
      </div>
      <TextField
        name="contactPersonName"
        label="Contact person (optional)"
        defaultValue={defaults?.contactPersonName}
        error={errors?.contactPersonName}
      />
      <TextField
        name="contactPersonEmail"
        label="Contact email (optional)"
        type="email"
        defaultValue={defaults?.contactPersonEmail}
        error={errors?.contactPersonEmail}
      />
      <TextField
        name="contactPersonMobile"
        label="Contact mobile (optional)"
        defaultValue={defaults?.contactPersonMobile}
        error={errors?.contactPersonMobile}
      />
      <div className="sm:col-span-2">
        <Field name="internalNotes" label="Internal notes (optional)" error={errors?.internalNotes}>
          <textarea
            id="internalNotes"
            name="internalNotes"
            rows={4}
            defaultValue={defaults?.internalNotes}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>
      </div>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save company"}
        </Button>
      </div>
    </div>
  );
}
