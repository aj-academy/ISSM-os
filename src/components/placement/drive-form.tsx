"use client";

import { Field, SelectField, TextField } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import type { PlacementActionResult } from "@/server/actions/placement";
import {
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_EMPLOYMENT_TYPES,
  PLACEMENT_WORK_MODE_LABELS,
  PLACEMENT_WORK_MODES,
} from "@/types/placement";

export function DriveForm({
  companies,
  defaults,
  result,
  pending,
  readOnly = false,
}: {
  companies: Array<{ id: string; label: string }>;
  defaults?: Record<string, string>;
  result: PlacementActionResult | null;
  pending: boolean;
  readOnly?: boolean;
}) {
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        name="companyId"
        label="Company"
        error={errors?.companyId}
        options={companies}
        defaultValue={defaults?.companyId}
        allowEmpty
        emptyLabel="Select an active company"
      />
      <TextField
        name="driveCode"
        label="Drive code"
        defaultValue={defaults?.driveCode}
        error={errors?.driveCode}
      />
      <TextField name="title" label="Title" defaultValue={defaults?.title} error={errors?.title} />
      <TextField
        name="jobRole"
        label="Job role"
        defaultValue={defaults?.jobRole}
        error={errors?.jobRole}
      />
      <div className="sm:col-span-2">
        <Field name="jobDescription" label="Job description (optional)" error={errors?.jobDescription}>
          <textarea
            id="jobDescription"
            name="jobDescription"
            rows={4}
            defaultValue={defaults?.jobDescription}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>
      </div>
      <Field name="employmentType" label="Employment type" error={errors?.employmentType}>
        <select
          id="employmentType"
          name="employmentType"
          defaultValue={defaults?.employmentType ?? "FULL_TIME"}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {PLACEMENT_EMPLOYMENT_TYPES.map((item) => (
            <option key={item} value={item}>
              {PLACEMENT_EMPLOYMENT_TYPE_LABELS[item]}
            </option>
          ))}
        </select>
      </Field>
      <Field name="workMode" label="Work mode" error={errors?.workMode}>
        <select
          id="workMode"
          name="workMode"
          defaultValue={defaults?.workMode ?? "ONSITE"}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {PLACEMENT_WORK_MODES.map((item) => (
            <option key={item} value={item}>
              {PLACEMENT_WORK_MODE_LABELS[item]}
            </option>
          ))}
        </select>
      </Field>
      <TextField
        name="ctcMin"
        label="CTC min (optional)"
        type="number"
        defaultValue={defaults?.ctcMin}
        error={errors?.ctcMin}
      />
      <TextField
        name="ctcMax"
        label="CTC max (optional)"
        type="number"
        defaultValue={defaults?.ctcMax}
        error={errors?.ctcMax}
      />
      <Field name="ctcCurrency" label="Currency" error={errors?.ctcCurrency}>
        <select
          id="ctcCurrency"
          name="ctcCurrency"
          defaultValue={defaults?.ctcCurrency ?? "INR"}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="INR">INR</option>
        </select>
      </Field>
      <TextField
        name="jobLocation"
        label="Job location"
        defaultValue={defaults?.jobLocation}
        error={errors?.jobLocation}
      />
      <TextField
        name="registrationOpensAt"
        label="Registration opens"
        type="datetime-local"
        defaultValue={defaults?.registrationOpensAt}
        error={errors?.registrationOpensAt}
      />
      <TextField
        name="registrationDeadline"
        label="Registration deadline"
        type="datetime-local"
        defaultValue={defaults?.registrationDeadline}
        error={errors?.registrationDeadline}
      />
      <TextField
        name="driveStartAt"
        label="Drive start"
        type="datetime-local"
        defaultValue={defaults?.driveStartAt}
        error={errors?.driveStartAt}
      />
      <TextField
        name="driveEndAt"
        label="Drive end (optional)"
        type="datetime-local"
        defaultValue={defaults?.driveEndAt}
        error={errors?.driveEndAt}
      />
      <div className="sm:col-span-2 rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
        Internal notes are visible to Placement operators. Opening a drive does not invite students
        in this phase.
      </div>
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
      {readOnly ? null : (
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending || companies.length === 0}>
            {pending ? "Saving..." : "Save draft"}
          </Button>
        </div>
      )}
    </div>
  );
}
