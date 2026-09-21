"use client";

import { useActionState } from "react";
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

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="studentProfileId" value={studentProfileId} />
      <Select name="programmeId" label="Programme" options={options.programmes} />
      <Select name="batchId" label="Batch" options={options.batches} />
      <Select name="semesterId" label="Semester" options={options.semesters} />
      <Select name="sectionId" label="Section" options={options.sections} />
      <Select name="specializationId" label="Specialization (optional)" options={options.specializations} allowEmpty />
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
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" size="compact" disabled={pending}>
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
  return (
    <form id={formId} action={formAction} className="grid gap-3 sm:grid-cols-2">
      <Select name="facultyProfileId" label="Faculty" options={options.faculty} />
      <Select name="subjectId" label="Subject" options={options.subjects} />
      <Select name="programmeId" label="Programme" options={options.programmes} />
      <Select name="batchId" label="Batch" options={options.batches} />
      <Select name="semesterId" label="Semester" options={options.semesters} />
      <Select name="sectionId" label="Section" options={options.sections} />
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
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
      {!hideSubmit ? (
        <div className="sm:col-span-2">
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Saving..." : "Create assignment"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function Select({
  name,
  label,
  options,
  allowEmpty = false,
}: {
  name: string;
  label: string;
  options: Option[];
  allowEmpty?: boolean;
}) {
  return (
    <Field name={name} label={label}>
      <select
        id={name}
        name={name}
        defaultValue=""
        className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
      >
        <option value="">{allowEmpty ? "None" : "Select…"}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
