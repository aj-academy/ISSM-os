"use client";

import { Field, SelectField, TextField } from "@/components/academic/fields";
import type { PlacementActionResult } from "@/server/actions/placement";
import {
  PLACEMENT_APPLICATION_AUDIENCE_LABELS,
  PLACEMENT_APPLICATION_AUDIENCES,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_EMPLOYMENT_TYPES,
  PLACEMENT_WORK_MODE_LABELS,
  PLACEMENT_WORK_MODES,
} from "@/types/placement";

export function DriveForm({
  companies,
  defaults,
  result,
  variant = "requirement",
}: {
  companies: Array<{ id: string; label: string }>;
  defaults?: Record<string, string>;
  result: PlacementActionResult | null;
  variant?: "requirement" | "schedule" | "full";
}) {
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {variant !== "schedule" ? (
      <>
      {variant === "full" ? (
        <div className="sm:col-span-2 space-y-2">
          <p className="text-sm font-medium">Drive code</p>
          <p className="text-sm">{defaults?.driveCode || "—"}</p>
        </div>
      ) : null}
      <div className="sm:col-span-2">
        <SelectField
          name="companyId"
          label="Company"
          error={errors?.companyId}
          options={companies}
          defaultValue={defaults?.companyId}
          allowEmpty
          emptyLabel="Select an active company"
        />
      </div>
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
      <Field name="applicationAudience" label="Application audience" error={errors?.applicationAudience}>
        <select
          id="applicationAudience"
          name="applicationAudience"
          defaultValue={defaults?.applicationAudience ?? "RESTRICTED"}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {PLACEMENT_APPLICATION_AUDIENCES.map((item) => (
            <option key={item} value={item}>
              {PLACEMENT_APPLICATION_AUDIENCE_LABELS[item]}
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
        label="Location"
        defaultValue={defaults?.jobLocation}
        error={errors?.jobLocation}
      />
      </>
      ) : null}
      {variant === "schedule" ? (
        <>
          <input type="hidden" name="companyId" value={defaults?.companyId ?? ""} />
          <input type="hidden" name="title" value={defaults?.title ?? ""} />
          <input type="hidden" name="jobRole" value={defaults?.jobRole ?? ""} />
          <input type="hidden" name="jobDescription" value={defaults?.jobDescription ?? ""} />
          <input type="hidden" name="employmentType" value={defaults?.employmentType ?? "FULL_TIME"} />
          <input type="hidden" name="workMode" value={defaults?.workMode ?? "ONSITE"} />
          <input type="hidden" name="applicationAudience" value={defaults?.applicationAudience ?? "RESTRICTED"} />
          <input type="hidden" name="ctcMin" value={defaults?.ctcMin ?? ""} />
          <input type="hidden" name="ctcMax" value={defaults?.ctcMax ?? ""} />
          <input type="hidden" name="ctcCurrency" value={defaults?.ctcCurrency ?? "INR"} />
          <input type="hidden" name="jobLocation" value={defaults?.jobLocation ?? ""} />
          <input type="hidden" name="internalNotes" value={defaults?.internalNotes ?? ""} />
        </>
      ) : null}
      {variant !== "requirement" ? (
      <>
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
      </>
      ) : null}
      {variant !== "schedule" ? (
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
      ) : null}
      {result && !result.ok ? (
        <p role="alert" className="sm:col-span-2 text-sm text-destructive">
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
