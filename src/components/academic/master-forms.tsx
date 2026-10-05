"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/academic/fields";
import type { MasterActionResult } from "@/server/actions/academic-masters";
import type { AcademicTab, MasterOption } from "@/types/academic-masters";

type Options = {
  programmes: MasterOption[];
  academicYears: MasterOption[];
  batches: Array<MasterOption & { programmeId: string }>;
  semesters: Array<MasterOption & { programmeId: string }>;
};

export function MasterForm({
  tab,
  options,
  defaults,
  result,
  pending,
  onCancel,
  hideSubmit = false,
}: {
  tab: AcademicTab;
  options: Options;
  defaults?: Record<string, string>;
  result: MasterActionResult | null;
  pending: boolean;
  onCancel?: () => void;
  hideSubmit?: boolean;
}) {
  const [programmeId, setProgrammeId] = useState(defaults?.programmeId ?? "");
  const batches = useMemo(
    () => options.batches.filter((item) => !programmeId || item.programmeId === programmeId),
    [options.batches, programmeId],
  );
  const semesters = useMemo(
    () => options.semesters.filter((item) => !programmeId || item.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {tab === "programmes" ? (
        <>
          <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
            ISSM currently offers MBA and PGPM.
          </p>
          <TextField name="code" label="Code" defaultValue={defaults?.code} error={errors?.code} />
          <TextField name="name" label="Name" defaultValue={defaults?.name} error={errors?.name} />
          <div className="sm:col-span-2">
            <TextField
              name="description"
              label="Description (optional)"
              defaultValue={defaults?.description}
              error={errors?.description}
            />
          </div>
        </>
      ) : null}

      {tab === "academic-years" ? (
        <>
          <TextField name="code" label="Code" defaultValue={defaults?.code} error={errors?.code} />
          <TextField name="name" label="Display name" defaultValue={defaults?.name} error={errors?.name} />
          <TextField
            name="startsOn"
            label="Starts on"
            type="date"
            defaultValue={defaults?.startsOn}
            error={errors?.startsOn}
          />
          <TextField
            name="endsOn"
            label="Ends on"
            type="date"
            defaultValue={defaults?.endsOn}
            error={errors?.endsOn}
          />
        </>
      ) : null}

      {tab === "batches" ? (
        <>
          <SelectField
            name="programmeId"
            label="Programme"
            options={options.programmes}
            defaultValue={defaults?.programmeId}
            error={errors?.programmeId}
            onChange={setProgrammeId}
          />
          <SelectField
            name="academicYearId"
            label="Academic year (optional)"
            options={options.academicYears}
            defaultValue={defaults?.academicYearId}
            error={errors?.academicYearId}
          />
          <TextField name="name" label="Name" defaultValue={defaults?.name} error={errors?.name} />
          <TextField name="code" label="Code (optional)" defaultValue={defaults?.code} error={errors?.code} />
        </>
      ) : null}

      {tab === "semesters" ? (
        <>
          <SelectField
            name="programmeId"
            label="Programme"
            options={options.programmes}
            defaultValue={defaults?.programmeId}
            error={errors?.programmeId}
          />
          <TextField name="name" label="Name" defaultValue={defaults?.name} error={errors?.name} />
          <TextField
            name="sequenceNo"
            label="Sequence number"
            type="number"
            defaultValue={defaults?.sequenceNo}
            error={errors?.sequenceNo}
          />
        </>
      ) : null}

      {tab === "sections" ? (
        <>
          <SelectField
            name="programmeContext"
            label="Programme"
            options={options.programmes}
            defaultValue={programmeId}
            error={errors?.batchId}
            onChange={setProgrammeId}
          />
          <SelectField
            name="batchId"
            label="Batch"
            options={batches}
            defaultValue={defaults?.batchId}
            error={errors?.batchId}
          />
          <SelectField
            name="semesterId"
            label="Semester"
            options={semesters}
            defaultValue={defaults?.semesterId}
            error={errors?.semesterId}
          />
          <TextField name="name" label="Section name" defaultValue={defaults?.name} error={errors?.name} />
          <TextField name="code" label="Code (optional)" defaultValue={defaults?.code} error={errors?.code} />
        </>
      ) : null}

      {tab === "subjects" ? (
        <>
          <SelectField
            name="programmeId"
            label="Programme"
            options={options.programmes}
            defaultValue={defaults?.programmeId}
            error={errors?.programmeId}
            onChange={setProgrammeId}
          />
          <SelectField
            name="semesterId"
            label="Semester (optional)"
            options={semesters}
            defaultValue={defaults?.semesterId}
            error={errors?.semesterId}
          />
          <TextField name="code" label="Code" defaultValue={defaults?.code} error={errors?.code} />
          <TextField name="name" label="Name" defaultValue={defaults?.name} error={errors?.name} />
        </>
      ) : null}

      {tab === "specializations" ? (
        <>
          <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
            Applicable from Semester 3 onward. Students in Semesters 1–2 do not select a specialization.
          </p>
          <SelectField
            name="programmeId"
            label="Programme"
            options={options.programmes}
            defaultValue={defaults?.programmeId}
            error={errors?.programmeId}
          />
          <TextField name="name" label="Name" defaultValue={defaults?.name} error={errors?.name} />
          <TextField name="code" label="Code (optional)" defaultValue={defaults?.code} error={errors?.code} />
        </>
      ) : null}

      {result && !result.ok ? (
        <p className="sm:col-span-2 text-sm text-destructive" role="alert">
          {result.message}
        </p>
      ) : null}
      {result?.ok ? (
        <p className="sm:col-span-2 text-sm text-foreground" role="status">
          {result.message}
        </p>
      ) : null}

      {!hideSubmit ? (
        <div className="sm:col-span-2 flex flex-wrap gap-2">
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Saving..." : defaults?.id ? "Save changes" : "Create"}
          </Button>
          {onCancel ? (
            <Button
              type="button"
              variant="secondary"
              size="compact"
              onClick={onCancel}
              disabled={pending}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
