"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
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
  const [batchId, setBatchId] = useState(initial.batchId);
  const [semesterId, setSemesterId] = useState(initial.semesterId);
  const [sectionId, setSectionId] = useState(initial.sectionId);

  const batches = useMemo(
    () =>
      options.batches.filter(
        (row) =>
          (!programmeId || row.programmeId === programmeId) &&
          (!academicYearId || row.academicYearId === academicYearId),
      ),
    [options.batches, programmeId, academicYearId],
  );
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
          (!academicYearId || row.academicYearId === academicYearId),
      ),
    [options.sections, batchId, semesterId, academicYearId],
  );

  const context: AcademicSchedulingContext = {
    programmeId,
    academicYearId,
    batchId,
    semesterId,
    sectionId,
  };
  const ready = hasCompleteClassContext(context);

  function continueToAllocate() {
    if (!ready) return;
    startTransition(() => {
      router.push(schedulingHref(basePath, "allocate", context));
    });
  }

  return (
    <div className="space-y-4 rounded-md border border-[var(--issm-line)] bg-white p-4">
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Select class</h2>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Choose programme, year, batch, semester and section once. This context stays for faculty
          allocation and timetable.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field
          label="Programme"
          value={programmeId}
          onChange={(next) => {
            setProgrammeId(next);
            setBatchId("");
            setSemesterId("");
            setSectionId("");
          }}
          options={options.programmes}
        />
        <Field
          label="Academic year"
          value={academicYearId}
          onChange={(next) => {
            setAcademicYearId(next);
            setBatchId("");
            setSectionId("");
          }}
          options={options.academicYears}
        />
        <Field
          label="Batch"
          value={batchId}
          onChange={(next) => {
            setBatchId(next);
            setSectionId("");
          }}
          options={batches}
          disabled={!programmeId || !academicYearId}
        />
        <Field
          label="Semester"
          value={semesterId}
          onChange={(next) => {
            setSemesterId(next);
            setSectionId("");
          }}
          options={semesters}
          disabled={!programmeId}
        />
        <Field
          label="Section"
          value={sectionId}
          onChange={setSectionId}
          options={sections}
          disabled={!batchId || !semesterId}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
        <p className="text-[12px] text-muted-foreground">
          {ready
            ? "Class selected. Continue to allocate subject faculty."
            : "Complete all fields to continue."}
        </p>
        <Button
          type="button"
          size="compact"
          disabled={!ready || pending}
          onClick={continueToAllocate}
        >
          {pending ? "Opening…" : "Continue to allocation"}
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
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  disabled?: boolean;
}) {
  return (
    <label className="grid gap-1 text-[12px]">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-[34px] rounded-md border border-input bg-background px-2 text-[13px] disabled:opacity-60"
      >
        <option value="">Select…</option>
        {options.map((row) => (
          <option key={row.id} value={row.id}>
            {row.label}
          </option>
        ))}
      </select>
    </label>
  );
}
