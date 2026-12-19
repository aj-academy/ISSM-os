"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  batchesForSchedulingYear,
  hasCompleteClassContext,
  schedulingHref,
  type AcademicSchedulingContext,
} from "@/lib/academic-scheduling";

type Option = { id: string; label: string };
type BatchOption = Option & { programmeId: string; academicYearId: string | null };
type SemesterOption = Option & { programmeId: string; sequenceNo?: number };
type SectionOption = Option & {
  batchId: string;
  semesterId: string;
  academicYearId: string | null;
  programmeId?: string;
};

export function ClassContextStep({
  basePath,
  initial,
  options,
}: {
  basePath: string;
  initial: AcademicSchedulingContext;
  options: {
    programmes: Option[];
    academicYears: Option[];
    batches: BatchOption[];
    semesters: SemesterOption[];
    sections: SectionOption[];
  };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [programmeId, setProgrammeId] = useState(initial.programmeId);
  const [academicYearId, setAcademicYearId] = useState(initial.academicYearId);
  const [batchId, setBatchId] = useState(() => {
    if (initial.batchId) return initial.batchId;
    const matches = batchesForSchedulingYear(options.batches, initial.programmeId, initial.academicYearId);
    return matches.length === 1 ? matches[0]!.id : "";
  });
  const [semesterId, setSemesterId] = useState(initial.semesterId);
  const [sectionId, setSectionId] = useState(initial.sectionId);

  const years = useMemo(() => {
    if (!programmeId) return options.academicYears;
    const linked = new Set(
      options.batches
        .filter((row) => row.programmeId === programmeId && row.academicYearId)
        .map((row) => row.academicYearId as string),
    );
    const scoped = options.academicYears.filter((row) => linked.has(row.id));
    return scoped.length > 0 ? scoped : options.academicYears;
  }, [options.academicYears, options.batches, programmeId]);

  const cohorts = useMemo(
    () => batchesForSchedulingYear(options.batches, programmeId, academicYearId),
    [options.batches, programmeId, academicYearId],
  );
  const uniqueBatchId = cohorts.length === 1 ? cohorts[0]!.id : "";
  const showBatchField = cohorts.length > 1 || (Boolean(batchId) && batchId !== uniqueBatchId);

  const semesters = useMemo(
    () => options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const sections = useMemo(
    () =>
      options.sections.filter(
        (row) =>
          (!batchId || row.batchId === batchId) &&
          (!semesterId || row.semesterId === semesterId) &&
          (!academicYearId || !row.academicYearId || row.academicYearId === academicYearId),
      ),
    [options.sections, batchId, semesterId, academicYearId],
  );

  const context: AcademicSchedulingContext = {
    programmeId,
    academicYearId,
    batchId: batchId || uniqueBatchId,
    semesterId,
    sectionId,
  };
  const ready = hasCompleteClassContext(context);
  const missingCohort = Boolean(programmeId && academicYearId && cohorts.length === 0);

  function chooseProgramme(next: string) {
    setProgrammeId(next);
    setAcademicYearId("");
    setBatchId("");
    setSemesterId("");
    setSectionId("");
  }

  function chooseYear(next: string) {
    const matches = batchesForSchedulingYear(options.batches, programmeId, next);
    setAcademicYearId(next);
    setBatchId(matches.length === 1 ? matches[0]!.id : "");
    setSectionId("");
  }

  function continueToAllocate() {
    if (!ready) return;
    startTransition(() => {
      router.push(schedulingHref(basePath, "allocate", context));
    });
  }

  return (
    <div className="min-w-0 space-y-4 rounded-md border border-[var(--issm-line)] bg-white p-4">
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Select class</h2>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Choose the class once. Academic Setup links each academic year to its programme cohort, so the batch is filled in when that link is unique.
        </p>
      </div>

      <div
        data-class-context-grid
        className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Field
          label="Programme"
          value={programmeId}
          onChange={chooseProgramme}
          options={options.programmes}
          emptyLabel={options.programmes.length === 0 ? "No programmes in Academic Setup" : "Select…"}
        />
        <Field
          label="Academic year"
          value={academicYearId}
          onChange={chooseYear}
          options={years}
          disabled={!programmeId}
          emptyLabel={
            !programmeId
              ? "Select a programme first"
              : years.length === 0
                ? "No academic year for this programme"
                : "Select…"
          }
        />
        {showBatchField ? (
          <Field
            label="Batch"
            value={batchId}
            onChange={(next) => {
              setBatchId(next);
              setSectionId("");
            }}
            options={cohorts}
            disabled={cohorts.length === 0}
            emptyLabel={cohorts.length === 0 ? "No batch for this academic year" : "Select…"}
          />
        ) : null}
        <Field
          label="Semester"
          value={semesterId}
          onChange={(next) => {
            setSemesterId(next);
            setSectionId("");
          }}
          options={semesters}
          disabled={!programmeId}
          emptyLabel={semesters.length === 0 ? "No semester for this programme" : "Select…"}
        />
        <Field
          label="Section"
          value={sectionId}
          onChange={setSectionId}
          options={sections}
          disabled={!context.batchId || !semesterId}
          emptyLabel={
            !context.batchId || !semesterId
              ? "Select the academic year and semester first"
              : sections.length === 0
                ? "No section for this class"
                : "Select…"
          }
        />
      </div>

      {missingCohort ? (
        <p className="text-[12px] text-destructive" role="status">
          No programme cohort is linked for this academic year yet. Create the Academic Year with the programme selected in Academic Setup.
        </p>
      ) : null}
      {cohorts.length > 1 ? (
        <p className="text-[12px] text-[var(--issm-muted)]" role="status">
          More than one batch uses this academic year. Select the batch before the section.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
        <p className="text-[12px] text-muted-foreground">
          {ready
            ? "Class selected. Continue to allocate subject faculty."
            : "Complete the class fields to continue."}
        </p>
        <Button
          type="button"
          size="compact"
          disabled={!ready || pending}
          onClick={continueToAllocate}
         loading={pending} loadingLabel="Opening…">
          Continue to allocation
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  options,
  disabled,
  emptyLabel = "Select…",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  disabled?: boolean;
  emptyLabel?: string;
}) {
  const selected = options.find((row) => row.id === value)?.label ?? "";
  return (
    <label className="grid min-w-0 gap-1 text-[12px]">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        disabled={disabled}
        title={selected || label}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full min-w-0 max-w-full truncate rounded-md border border-input bg-background px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60"
      >
        <option value="">{emptyLabel}</option>
        {options.map((row) => (
          <option key={row.id} value={row.id}>
            {row.label}
          </option>
        ))}
      </select>
    </label>
  );
}
