"use client";

import { Field, TextField } from "@/components/academic/fields";
import type { PlacementCompanyActionResult } from "@/server/actions/placement";
import { PLACEMENT_COMPANY_STATUS_LABELS, PLACEMENT_COMPANY_STATUSES } from "@/types/placement";

export function CompanyForm({
  defaults,
  result,
}: {
  defaults?: Record<string, string>;
  result: PlacementCompanyActionResult | null;
}) {
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  return (
    <div className="grid max-w-5xl grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
      <TextField
        name="companyName"
        label="Company Name"
        defaultValue={defaults?.companyName}
        error={errors?.companyName}
      />
      <TextField
        name="industry"
        label="Industry"
        defaultValue={defaults?.industry}
        error={errors?.industry}
      />
      <TextField
        name="website"
        label="Website"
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
      <TextField
        name="contactPersonName"
        label="Contact Person"
        defaultValue={defaults?.contactPersonName}
        error={errors?.contactPersonName}
      />
      <TextField
        name="contactPersonRole"
        label="Role"
        defaultValue={defaults?.contactPersonRole}
        error={errors?.contactPersonRole}
      />
      <TextField
        name="contactPersonEmail"
        label="Email"
        type="email"
        defaultValue={defaults?.contactPersonEmail}
        error={errors?.contactPersonEmail}
      />
      <TextField
        name="contactPersonMobile"
        label="Mobile / WhatsApp"
        defaultValue={defaults?.contactPersonMobile}
        error={errors?.contactPersonMobile}
      />
      <div className="md:col-span-2">
        <Field name="internalNotes" label="Notes" error={errors?.internalNotes}>
          <textarea
            id="internalNotes"
            name="internalNotes"
            rows={2}
            defaultValue={defaults?.internalNotes}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>
      </div>
      {result && !result.ok ? (
        <p role="alert" className="md:col-span-2 text-sm text-destructive">
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
