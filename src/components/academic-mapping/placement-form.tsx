"use client";

import { useActionState, useMemo, useState } from "react";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import {
  specializationAppliesForSemesterSequence,
  specializationFieldLabel,
  specializationHelperText,
} from "@/lib/academic/specialization-policy";
import {
  createAssignmentAction,
  createEnrolmentAction,
  progressEnrolmentAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";

type Option = {
  id: string;
  label: string;
  programmeId?: string;
  batchId?: string;
  semesterId?: string | null;
  sequenceNo?: number;
};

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
    semesters: Array<Option & { programmeId: string; sequenceNo?: number }>;
    sections: Array<Option & { batchId: string; semesterId: string }>;
    specializations: Array<Option & { programmeId: string }>;
  };
}) {
  const toast = useAcademicToast();
  const action = mode === "progress" ? progressEnrolmentAction : createEnrolmentAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(
          mode === "progress"
            ? "Student enrolment updated successfully."
            : "Student enrolment saved successfully.",
        );
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to save enrolment."));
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
  const specializations = useMemo(
    () => options.specializations.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.specializations, programmeId],
  );
  const selectedSemester = semesters.find((row) => row.id === semesterId);
  const specializationApplies = specializationAppliesForSemesterSequence(selectedSemester?.sequenceNo);

  return (
    <form data-issm-confirm="save" action={formAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="studentProfileId" value={studentProfileId} />
      <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
        Choose Programme first, then Batch and Semester, then Section. Specialization applies from
        Semester 3 onward.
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
      {specializationApplies ? (
        <div className="sm:col-span-2 grid gap-1">
          <CascadingSelect
            name="specializationId"
            label={specializationFieldLabel(true)}
            options={specializations}
            allowEmpty={false}
            disabled={!programmeId}
          />
          <p className="text-[11px] text-[var(--issm-muted)]">{specializationHelperText(true)}</p>
        </div>
      ) : (
        <div className="sm:col-span-2 rounded-md border border-dashed border-[var(--issm-line)] px-3 py-2">
          <input type="hidden" name="specializationId" value="" />
          <p className="text-[13px] font-medium text-[var(--issm-ink)]">
            {specializationFieldLabel(false)}
          </p>
          <p className="text-[12px] text-[var(--issm-muted)]">{specializationHelperText(false)}</p>
        </div>
      )}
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
  initialContext,
  lockContext = false,
  campusName = null,
}: {
  options: {
    faculty: Option[];
    programmes: Option[];
    academicYears?: Option[];
    batches: Array<Option & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<Option & { programmeId: string }>;
    sections: Array<
      Option & { batchId: string; semesterId: string; academicYearId?: string | null }
    >;
    subjects: Array<Option & { programmeId?: string; semesterId?: string | null }>;
  };
  formId?: string;
  hideSubmit?: boolean;
  initialContext?: {
    programmeId?: string;
    academicYearId?: string;
    batchId?: string;
    semesterId?: string;
    sectionId?: string;
    subjectId?: string;
    facultyProfileId?: string;
  };
  lockContext?: boolean;
  campusName?: string | null;
}) {
  const toast = useAcademicToast();
  const today = new Date().toISOString().slice(0, 10);
  const [programmeId, setProgrammeId] = useState(initialContext?.programmeId ?? "");
  const [academicYearId, setAcademicYearId] = useState(initialContext?.academicYearId ?? "");
  const [batchId, setBatchId] = useState(initialContext?.batchId ?? "");
  const [semesterId, setSemesterId] = useState(initialContext?.semesterId ?? "");
  const [sectionId, setSectionId] = useState(initialContext?.sectionId ?? "");
  const [facultyProfileId, setFacultyProfileId] = useState(initialContext?.facultyProfileId ?? "");
  const [facultySearch, setFacultySearch] = useState("");
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(
    initialContext?.subjectId ? [initialContext.subjectId] : [],
  );
  const [result, setResult] = useState<MappingActionResult | null>(null);
  const [pending, setPending] = useState(false);

  const filteredFaculty = useMemo(() => {
    const q = facultySearch.trim().toLowerCase();
    if (!q) return options.faculty;
    return options.faculty.filter((row) => row.label.toLowerCase().includes(q));
  }, [facultySearch, options.faculty]);

  const academicYears = useMemo(() => {
    const allYears = options.academicYears ?? [];
    if (!programmeId) return allYears;
    const yearIds = new Set(
      options.batches
        .filter((b) => b.programmeId === programmeId && b.academicYearId)
        .map((b) => b.academicYearId as string),
    );
    const matching = allYears.filter((row) => yearIds.has(row.id));
    return matching.length > 0 ? matching : allYears;
  }, [options.academicYears, options.batches, programmeId]);

  const batches = useMemo(
    () =>
      options.batches.filter((row) => {
        if (programmeId && row.programmeId !== programmeId) return false;
        if (academicYearId && row.academicYearId && row.academicYearId !== academicYearId) {
          return false;
        }
        return true;
      }),
    [options.batches, programmeId, academicYearId],
  );
  // Prefer unique programme+year → batch resolution (Academic Year UX).
  const autoBatchId =
    programmeId && academicYearId && batches.length === 1 ? batches[0]!.id : "";
  const effectiveBatchId = autoBatchId || batchId;
  const semesters = useMemo(
    () => options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const sections = useMemo(
    () =>
      options.sections.filter((row) => {
        if (effectiveBatchId && row.batchId !== effectiveBatchId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        if (academicYearId && row.academicYearId && row.academicYearId !== academicYearId) {
          return false;
        }
        return true;
      }),
    [options.sections, effectiveBatchId, semesterId, academicYearId],
  );
  const subjects = useMemo(
    () =>
      options.subjects.filter((row) => {
        if (programmeId && row.programmeId && row.programmeId !== programmeId) return false;
        if (semesterId && row.semesterId && row.semesterId !== semesterId) return false;
        return true;
      }),
    [options.subjects, programmeId, semesterId],
  );

  function toggleSubject(id: string, checked: boolean) {
    setSelectedSubjects((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((item) => item !== id),
    );
  }

  async function onSubmit(formData: FormData) {
    setPending(true);
    setResult(null);
    const subjectIds = selectedSubjects.length > 0 ? selectedSubjects : [];
    if (subjectIds.length === 0) {
      setResult({ ok: false, message: "Select at least one subject." });
      setPending(false);
      return;
    }
    const effectiveFacultyId = facultyProfileId || String(formData.get("facultyProfileId") ?? "");
    const effectiveProgrammeId = programmeId || String(formData.get("programmeId") ?? "");
    const resolvedBatchId =
      autoBatchId || batchId || String(formData.get("batchId") ?? "");
    const effectiveSemesterId = semesterId || String(formData.get("semesterId") ?? "");
    const effectiveSectionId = sectionId || String(formData.get("sectionId") ?? "");
    if (!effectiveFacultyId) {
      setResult({ ok: false, message: "Select an active faculty member." });
      setPending(false);
      return;
    }
    if (!resolvedBatchId) {
      setResult({
        ok: false,
        message:
          batches.length === 0
            ? "No programme cohort is linked to this Academic Year. Create it in Academic Setup first."
            : "Multiple cohorts match this Academic Year. Select the correct cohort before saving.",
      });
      setPending(false);
      return;
    }
    let created = 0;
    let lastError: MappingActionResult | null = null;
    for (const subjectId of subjectIds) {
      const payload = new FormData();
      for (const [key, value] of formData.entries()) {
        if (key === "subjectId" || key === "subjectIds") continue;
        payload.set(key, value);
      }
      payload.set("facultyProfileId", effectiveFacultyId);
      if (effectiveProgrammeId) payload.set("programmeId", effectiveProgrammeId);
      payload.set("batchId", resolvedBatchId);
      if (effectiveSemesterId) payload.set("semesterId", effectiveSemesterId);
      if (effectiveSectionId) payload.set("sectionId", effectiveSectionId);
      payload.set("subjectId", subjectId);
      const next = await createAssignmentAction(payload);
      if (next.ok) created += 1;
      else lastError = next;
    }
    if (created > 0) {
      const message =
        created === subjectIds.length
          ? "Teaching assignment saved successfully."
          : `Saved ${created} of ${subjectIds.length} subjects. ${lastError?.message ?? "Some duplicates may already exist."}`;
      setResult({ ok: true, message });
      toast.success(message);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("issm:mapping-assignment-saved", { detail: { ok: true } }));
      }
    } else {
      const fail = lastError ?? { ok: false as const, message: "Assignments could not be saved." };
      setResult(fail);
      toast.error(academicFeedbackMessage(fail.message, "Unable to save teaching assignment."));
    }
    setPending(false);
  }

  return (
    <form data-issm-confirm="save" id={formId} action={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-[var(--issm-muted)]">
          One faculty can teach multiple subjects in the same class. Select the hierarchy and tick
          every subject they teach.
        </p>
        {campusName ? (
          <span className="inline-flex rounded-full border border-[var(--issm-line)] bg-[#f7f8fb] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--issm-navy)]">
            Campus: {campusName}
          </span>
        ) : null}
      </div>
      <div className="sm:col-span-2 grid gap-2 sm:grid-cols-2">
        <Field name="facultySearchFilter" label="Filter faculty">
          <input
            id="facultySearchFilter"
            type="search"
            value={facultySearch}
            onChange={(event) => setFacultySearch(event.target.value)}
            placeholder="Search active faculty by name or ID…"
            className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
          />
        </Field>
        <CascadingSelect
          name="facultyProfileId"
          label="Faculty"
          options={filteredFaculty}
          value={facultyProfileId}
          onChange={setFacultyProfileId}
        />
      </div>
      <CascadingSelect
        name="programmeId"
        label="Programme"
        options={options.programmes}
        value={programmeId}
        disabled={lockContext}
        onChange={(next) => {
          setProgrammeId(next);
          setAcademicYearId("");
          setBatchId("");
          setSemesterId("");
          setSectionId("");
          setSelectedSubjects([]);
        }}
      />
      <CascadingSelect
        name="academicYearId"
        label="Academic Year"
        options={academicYears}
        value={academicYearId}
        onChange={(next) => {
          setAcademicYearId(next);
          setBatchId("");
          setSectionId("");
          setSelectedSubjects([]);
        }}
        allowEmpty
        disabled={lockContext || !programmeId}
        emptyHint="Select a programme first"
      />
      {autoBatchId ? (
        <input type="hidden" name="batchId" value={autoBatchId} />
      ) : (
        <CascadingSelect
          name="batchId"
          label="Programme cohort"
          options={batches}
          value={batchId}
          onChange={(next) => {
            setBatchId(next);
            setSectionId("");
          }}
          disabled={lockContext || !programmeId || !academicYearId}
          emptyHint={
            !programmeId
              ? "Select a programme first"
              : !academicYearId
                ? "Select an academic year first"
                : batches.length === 0
                  ? "No cohort linked for this academic year"
                  : "Select cohort…"
          }
        />
      )}
      {programmeId && academicYearId && batches.length === 0 ? (
        <p className="sm:col-span-2 text-[12px] text-destructive">
          No programme cohort is linked to this Academic Year on the active campus. Create the
          Academic Year with this programme in Academic Setup first.
        </p>
      ) : null}
      <CascadingSelect
        name="semesterId"
        label="Semester"
        options={semesters}
        value={semesterId}
        onChange={(next) => {
          setSemesterId(next);
          setSectionId("");
          setSelectedSubjects([]);
        }}
        disabled={lockContext || !programmeId}
        emptyHint="Select a programme first"
      />
      <CascadingSelect
        name="sectionId"
        label="Section"
        options={sections}
        value={sectionId}
        onChange={setSectionId}
        disabled={lockContext || !effectiveBatchId || !semesterId}
        emptyHint="Select academic year and semester first"
      />
      <div className="sm:col-span-2 space-y-2 rounded-md border border-[var(--issm-line)] p-3">
        <p className="text-[13px] font-medium text-[var(--issm-ink)]">Subjects</p>
        <p className="text-[12px] text-[var(--issm-muted)]">
          Select one or more subjects for this faculty in the chosen section.
        </p>
        {subjects.length === 0 ? (
          <p className="text-[12px] text-[var(--issm-muted)]">
            No subjects match this programme/semester yet. Finish Academic Setup first.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {subjects.map((subject) => {
              const checked = selectedSubjects.includes(subject.id);
              return (
                <label
                  key={subject.id}
                  className="flex items-start gap-2 rounded-md border border-[var(--issm-line)] px-2 py-1.5 text-[13px]"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={checked}
                    onChange={(event) => toggleSubject(subject.id, event.target.checked)}
                  />
                  <span>{subject.label}</span>
                </label>
              );
            })}
          </div>
        )}
      </div>
      <Field name="effectiveFrom" label="Effective start date">
        <input
          id="effectiveFrom"
          name="effectiveFrom"
          type="date"
          defaultValue={today}
          required
          className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
        />
      </Field>
      <Field name="effectiveTo" label="Effective end date (optional)">
        <input
          id="effectiveTo"
          name="effectiveTo"
          type="date"
          className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
        />
      </Field>
      <div className="sm:col-span-2">
        <Field name="changeReason" label="Reason (optional)">
          <input
            id="changeReason"
            name="changeReason"
            className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
          />
        </Field>
      </div>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      {!hideSubmit ? (
        <div className="sm:col-span-2">
          <Button
            type="submit"
            size="compact"
            loading={pending}
            loadingLabel="Saving…"
            disabled={
              pending ||
              !facultyProfileId ||
              !programmeId ||
              !effectiveBatchId ||
              !semesterId ||
              !sectionId ||
              selectedSubjects.length === 0
            }
          >
            {`Create ${selectedSubjects.length || ""} assignment${selectedSubjects.length === 1 ? "" : "s"}`.replace(
              "  ",
              " ",
            )}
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
