"use client";

import { useActionState, useMemo, useState } from "react";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import {
  createAssignmentAction,
  createEnrolmentAction,
  progressEnrolmentAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";

type Option = { id: string; label: string; programmeId?: string; batchId?: string; semesterId?: string };

export function EnrolmentForm({
  studentProfileId,
  mode,
  options,
}: {
  studentProfileId: string;
  mode: "assign" | "progress";
  options: {
    programmes: Option[];
    batches: Array<Option & { programmeId: string }>;
    semesters: Array<Option & { programmeId: string }>;
    sections: Array<Option & { batchId: string; semesterId: string }>;
    specializations: Array<Option & { programmeId: string }>;
  };
}) {
  const action = mode === "progress" ? progressEnrolmentAction : createEnrolmentAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => action(formData),
    null,
  );
  const today = new Date().toISOString().slice(0, 10);
  const [programmeId, setProgrammeId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");

  const batches = useMemo(
    () => options.batches.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.batches, programmeId],
  );
  const semesters = useMemo(
    () => options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const sections = useMemo(
    () =>
      options.sections.filter((row) => {
        if (batchId && row.batchId !== batchId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        return true;
      }),
    [options.sections, batchId, semesterId],
  );
  const specializations = useMemo(
    () => options.specializations.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.specializations, programmeId],
  );

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="studentProfileId" value={studentProfileId} />
      <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
        Choose Programme first, then Batch and Semester, then Section.
      </p>
      <CascadingSelect
        name="programmeId"
        label="Programme"
        options={options.programmes}
        value={programmeId}
        onChange={(next) => {
          setProgrammeId(next);
          setBatchId("");
          setSemesterId("");
        }}
      />
      <CascadingSelect
        name="batchId"
        label="Batch"
        options={batches}
        value={batchId}
        onChange={setBatchId}
        disabled={!programmeId}
        emptyHint="Select a programme first"
      />
      <CascadingSelect
        name="semesterId"
        label="Semester"
        options={semesters}
        value={semesterId}
        onChange={setSemesterId}
        disabled={!programmeId}
        emptyHint="Select a programme first"
      />
      <CascadingSelect
        name="sectionId"
        label="Section"
        options={sections}
        disabled={!batchId || !semesterId}
        emptyHint="Select batch and semester first"
      />
      <CascadingSelect
        name="specializationId"
        label="Specialization (optional)"
        options={specializations}
        allowEmpty
        disabled={!programmeId}
      />
      <Field name="effectiveFrom" label="Effective from">
        <input
          id="effectiveFrom"
          name="effectiveFrom"
          type="date"
          defaultValue={today}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        />
      </Field>
      <Field name="changeReason" label="Reason (optional)">
        <input
          id="changeReason"
          name="changeReason"
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        />
      </Field>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" size="compact" disabled={pending || !programmeId || !batchId || !semesterId}>
          {pending ? "Saving..." : mode === "progress" ? "Confirm progression" : "Assign enrolment"}
        </Button>
      </div>
    </form>
  );
}

export function AssignmentForm({
  options,
  formId,
  hideSubmit = false,
}: {
  options: {
    faculty: Option[];
    programmes: Option[];
    batches: Array<Option & { programmeId: string }>;
    semesters: Array<Option & { programmeId: string }>;
    sections: Array<Option & { batchId: string; semesterId: string }>;
    subjects: Option[];
  };
  formId?: string;
  hideSubmit?: boolean;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await createAssignmentAction(formData);
      if (typeof window !== "undefined" && next.ok) {
        window.dispatchEvent(new CustomEvent("issm:mapping-assignment-saved", { detail: next }));
      }
      return next;
    },
    null,
  );
  const today = new Date().toISOString().slice(0, 10);
  const [programmeId, setProgrammeId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");

  const batches = useMemo(
    () => options.batches.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.batches, programmeId],
  );
  const semesters = useMemo(
    () => options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const sections = useMemo(
    () =>
      options.sections.filter((row) => {
        if (batchId && row.batchId !== batchId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        return true;
      }),
    [options.sections, batchId, semesterId],
  );

  return (
    <form id={formId} action={formAction} className="grid gap-3 sm:grid-cols-2">
      <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
        Map faculty to a subject and class section. After saving, open Timetable to schedule classes.
      </p>
      <CascadingSelect name="facultyProfileId" label="Faculty" options={options.faculty} />
      <CascadingSelect name="subjectId" label="Subject" options={options.subjects} />
      <CascadingSelect
        name="programmeId"
        label="Programme"
        options={options.programmes}
        value={programmeId}
        onChange={(next) => {
          setProgrammeId(next);
          setBatchId("");
          setSemesterId("");
        }}
      />
      <CascadingSelect
        name="batchId"
        label="Batch"
        options={batches}
        value={batchId}
        onChange={setBatchId}
        disabled={!programmeId}
        emptyHint="Select a programme first"
      />
      <CascadingSelect
        name="semesterId"
        label="Semester"
        options={semesters}
        value={semesterId}
        onChange={setSemesterId}
        disabled={!programmeId}
        emptyHint="Select a programme first"
      />
      <CascadingSelect
        name="sectionId"
        label="Section"
        options={sections}
        disabled={!batchId || !semesterId}
        emptyHint="Select batch and semester first"
      />
      <Field name="effectiveFrom" label="Effective from">
        <input
          id="effectiveFrom"
          name="effectiveFrom"
          type="date"
          defaultValue={today}
          className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
        />
      </Field>
      <Field name="changeReason" label="Reason (optional)">
        <input
          id="changeReason"
          name="changeReason"
          className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
        />
      </Field>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
          {result.ok ? " Next: open Timetable to schedule this class." : ""}
        </p>
      ) : null}
      {!hideSubmit ? (
        <div className="sm:col-span-2">
          <Button type="submit" size="compact" disabled={pending || !programmeId || !batchId || !semesterId}>
            {pending ? "Saving..." : "Create assignment"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function CascadingSelect({
  name,
  label,
  options,
  allowEmpty = false,
  value,
  onChange,
  disabled = false,
  emptyHint,
}: {
  name: string;
  label: string;
  options: Option[];
  allowEmpty?: boolean;
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  emptyHint?: string;
}) {
  const controlled = value !== undefined;
  return (
    <Field name={name} label={label}>
      <select
        id={name}
        name={name}
        required={!allowEmpty}
        disabled={disabled}
        value={controlled ? value : undefined}
        defaultValue={controlled ? undefined : ""}
        onChange={
          onChange
            ? (event) => {
                onChange(event.target.value);
              }
            : undefined
        }
        className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px] disabled:opacity-60"
      >
        <option value="">{disabled && emptyHint ? emptyHint : allowEmpty ? "None" : "Select…"}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
