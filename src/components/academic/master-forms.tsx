"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/academic/fields";
import type { MasterActionResult } from "@/server/actions/academic-masters";
import type { AcademicTab, MasterOption } from "@/types/academic-masters";

type Options = {
  programmes: Array<MasterOption & { code?: string }>;
  academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
  batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
  semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
  specializations?: Array<MasterOption & { programmeId: string }>;
};

export function MasterForm({
  tab,
  options,
  defaults,
  result,
  pending,
  onCancel,
  hideSubmit = false,
  facultyAllocationSlot = null,
}: {
  tab: AcademicTab;
  options: Options;
  defaults?: Record<string, string>;
  result: MasterActionResult | null;
  pending: boolean;
  onCancel?: () => void;
  hideSubmit?: boolean;
  /** Optional section faculty allocation UI (edit mode). */
  facultyAllocationSlot?: ReactNode;
}) {
  const [programmeId, setProgrammeId] = useState(defaults?.programmeId ?? "");
  const [academicYearId, setAcademicYearId] = useState(defaults?.academicYearId ?? "");
  const [semesterId, setSemesterId] = useState(defaults?.semesterId ?? "");
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  const batchesForProgramme = options.batches.filter(
    (item) => !programmeId || item.programmeId === programmeId,
  );
  const yearIds = new Set(
    batchesForProgramme.map((batch) => batch.academicYearId).filter(Boolean) as string[],
  );
  const linkedYears = options.academicYears.filter((year) => yearIds.has(year.id));
  const yearsForProgramme =
    programmeId && linkedYears.length > 0 ? linkedYears : options.academicYears;
  const semesters = options.semesters.filter(
    (item) => !programmeId || item.programmeId === programmeId,
  );
  const resolvedBatchId = defaults?.batchId
    ? defaults.batchId
    : !programmeId || !academicYearId
      ? ""
      : (batchesForProgramme.find((batch) => batch.academicYearId === academicYearId)?.id ?? "");
  const selectedSemester = semesters.find((row) => row.id === semesterId);
  const specializationRequired = (selectedSemester?.sequenceNo ?? 0) >= 3;
  const specializations = (options.specializations ?? []).filter(
    (item) => !programmeId || item.programmeId === programmeId,
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {tab === "programmes" ? (
        <>
          <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
            ISSM currently offers MBA and PGPM.
          </p>
          <TextField name="code" label="Programme code" defaultValue={defaults?.code} error={errors?.code} />
          <TextField name="name" label="Programme" defaultValue={defaults?.name} error={errors?.name} />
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
          {!defaults?.id ? (
            <SelectField
              name="programmeId"
              label="Programme"
              options={options.programmes}
              defaultValue={defaults?.programmeId}
              error={errors?.programmeId}
              onChange={setProgrammeId}
              allowEmpty={false}
              required
            />
          ) : (
            <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
              Programme cohorts are linked with <strong>Link programme</strong> on the Academic Years
              list. Editing here updates year dates and labels only.
            </p>
          )}
          <TextField name="name" label="Academic year" defaultValue={defaults?.name} error={errors?.name} />
          <TextField name="code" label="Code" defaultValue={defaults?.code} error={errors?.code} />
          <TextField
            name="startsOn"
            label="Start date"
            type="date"
            defaultValue={defaults?.startsOn}
            error={errors?.startsOn}
          />
          <TextField
            name="endsOn"
            label="End date"
            type="date"
            defaultValue={defaults?.endsOn}
            error={errors?.endsOn}
          />
          {!defaults?.id ? (
            <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
              A programme is required. Creating this year also creates the campus programme cohort used
              for enrolment and scheduling.
            </p>
          ) : null}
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
            onChange={setProgrammeId}
          />
          <SelectField
            name="academicYearContext"
            label="Academic year"
            options={yearsForProgramme}
            defaultValue={academicYearId}
            error={errors?.programmeId}
            onChange={setAcademicYearId}
          />
          <TextField name="name" label="Semester" defaultValue={defaults?.name} error={errors?.name} />
          <TextField
            name="sequenceNo"
            label="Sequence number"
            type="number"
            defaultValue={defaults?.sequenceNo}
            error={errors?.sequenceNo}
          />
          <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
            Semesters belong to a programme. Academic year helps keep Setup context clear for sections.
          </p>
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
            onChange={(value) => {
              setProgrammeId(value);
              setAcademicYearId("");
            }}
          />
          <SelectField
            name="academicYearContext"
            label="Academic year"
            options={yearsForProgramme}
            defaultValue={academicYearId}
            error={errors?.batchId}
            onChange={setAcademicYearId}
          />
          <input type="hidden" name="batchId" value={resolvedBatchId} />
          {!resolvedBatchId ? (
            <p className="sm:col-span-2 text-[12px] text-destructive">
              No programme cohort is linked for this academic year yet. Create the Academic Year with
              the programme selected first.
            </p>
          ) : null}
          <SelectField
            name="semesterId"
            label="Semester"
            options={semesters}
            defaultValue={defaults?.semesterId}
            error={errors?.semesterId}
            onChange={setSemesterId}
          />
          {specializationRequired ? (
            <SelectField
              name="specializationContext"
              label="Specialization"
              options={specializations}
              defaultValue={defaults?.specializationId}
            />
          ) : (
            <p className="text-[12px] text-[var(--issm-muted)] sm:col-span-1 sm:self-end">
              Specialization: General (sequence {selectedSemester?.sequenceNo ?? "—"} — Semesters 1–2)
            </p>
          )}
          <TextField name="name" label="Section name" defaultValue={defaults?.name} error={errors?.name} />
          <TextField name="code" label="Code (optional)" defaultValue={defaults?.code} error={errors?.code} />
          {facultyAllocationSlot}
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
            label="Semester"
            options={semesters}
            defaultValue={defaults?.semesterId}
            error={errors?.semesterId}
          />
          <TextField name="code" label="Code" defaultValue={defaults?.code} error={errors?.code} />
          <TextField name="name" label="Subject" defaultValue={defaults?.name} error={errors?.name} />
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
