"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import {
  AcademicConfirmDialog,
  AcademicDiscardChangesDialog,
} from "@/components/academic/academic-confirm-dialog";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { Field } from "@/components/academic/fields";
import { useUnsavedChangesGuard } from "@/components/academic/use-unsaved-changes-guard";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { Button } from "@/components/ui/button";
import {
  specializationAppliesForSemesterSequence,
  specializationFieldLabel,
  specializationHelperText,
} from "@/lib/academic/specialization-policy";
import {
  fileKindLabel,
  formatByteSize,
  formatStudentDate,
} from "@/lib/academic/student-record-helpers";
import { cn } from "@/lib/utils";
import { updateStudentAction, type PeopleActionResult } from "@/server/actions/students";
import {
  archiveStudentDocumentInEditorAction,
  getStudentComplianceSubmissionSignedUrlAction,
  getStudentDocumentSignedUrlAction,
  loadStudentEditContextAction,
  replaceStudentDocumentInEditorAction,
  saveStudentAcademicPlacementAction,
  uploadStudentDocumentInEditorAction,
} from "@/server/actions/student-workspace";
import {
  ACADEMIC_DOCUMENT_CATEGORY_LABELS,
  ACADEMIC_DOCUMENT_STATUS_LABELS,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  type AcademicDocumentCategory,
  type AcademicDocumentMetadata,
} from "@/types/academic-documents";
import {
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS,
} from "@/types/academic-document-compliance";
import { STUDENT_STATUS_LABELS, STUDENT_STATUSES } from "@/types/people";
import type { StudentEditContext } from "@/types/student-workspace";

export type StudentEditorTab = "basic" | "academic" | "documents";

const STUDENT_DOCUMENT_CATEGORIES: Array<{
  value: AcademicDocumentCategory;
  label: string;
}> = [
  { value: "STUDENT_CERTIFICATE", label: ACADEMIC_DOCUMENT_CATEGORY_LABELS.STUDENT_CERTIFICATE },
  {
    value: "STUDENT_ACADEMIC_RECORD",
    label: ACADEMIC_DOCUMENT_CATEGORY_LABELS.STUDENT_ACADEMIC_RECORD,
  },
  {
    value: "STUDENT_SUPPORTING_FILE",
    label: ACADEMIC_DOCUMENT_CATEGORY_LABELS.STUDENT_SUPPORTING_FILE,
  },
  {
    value: "STUDENT_INSTITUTIONAL",
    label: ACADEMIC_DOCUMENT_CATEGORY_LABELS.STUDENT_INSTITUTIONAL,
  },
];

export function StudentEditDialog({
  studentId,
  initialName,
  initialTab = "basic",
  onClose,
  onSaved,
}: {
  studentId: string;
  initialName?: string;
  initialTab?: StudentEditorTab;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [tab, setTab] = useState<StudentEditorTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [context, setContext] = useState<StudentEditContext | null>(null);
  const [basicDirty, setBasicDirty] = useState(false);
  const [academicDirty, setAcademicDirty] = useState(false);

  const isDirty = basicDirty || academicDirty;
  const guard = useUnsavedChangesGuard(isDirty);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await loadStudentEditContextAction(studentId);
    if (res.ok) {
      setContext(res.data);
      setError(null);
    } else {
      setError(res.message);
    }
    setLoading(false);
  }, [studentId]);

  // Single mount/studentId fetch — retry uses load(); do not duplicate both paths.
  useEffect(() => {
    let active = true;
    void loadStudentEditContextAction(studentId).then((res) => {
      if (!active) return;
      if (res.ok) {
        setContext(res.data);
        setError(null);
      } else {
        setError(res.message);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [studentId]);

  const handleUpdated = useCallback(
    (nextContext?: StudentEditContext) => {
      if (nextContext) {
        setContext(nextContext);
      } else {
        void load();
      }
      // Mutation server actions already revalidatePath; avoid duplicate full RSC refresh.
      onSaved?.();
    },
    [load, onSaved],
  );

  const student = context?.student;

  return (
    <>
      <AcademicDialog
        title={student ? `Edit student — ${student.full_name}` : `Edit student${initialName ? ` — ${initialName}` : ""}`}
        subtitle={
          student
            ? `${student.register_number} · ${context?.currentCampusLabel ?? "No campus assigned"}`
            : undefined
        }
        size="workspace"
        onClose={onClose}
        beforeClose={guard.beforeClose}
        loading={loading}
        error={error}
        onRetry={load}
        footer={
          <Button
            type="button"
            size="compact"
            variant="outline"
            onClick={() => guard.requestClose(onClose)}
          >
            Close
          </Button>
        }
      >
        {context ? (
          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="Edit student sections"
              className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-2"
            >
              {(
                [
                  { id: "basic", label: "1. Basic Information" },
                  { id: "academic", label: "2. Academic Information" },
                  {
                    id: "documents",
                    label: `3. Documents (${context.documents.filter((d) => d.status === "ACTIVE").length})`,
                  },
                ] as const
              ).map((item) => {
                const selected = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`student-edit-tab-${item.id}`}
                    aria-selected={selected}
                    aria-controls={`student-edit-panel-${item.id}`}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "cursor-pointer rounded-md border px-3 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-navy)]"
                        : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {tab === "basic" ? (
              <div
                role="tabpanel"
                id="student-edit-panel-basic"
                aria-labelledby="student-edit-tab-basic"
              >
                <BasicInformationTab
                  key={`${context.student.id}:${context.student.updated_at}:${context.student.full_name}:${context.student.mobile ?? ""}:${context.student.status}`}
                  context={context}
                  onDirtyChange={setBasicDirty}
                  onSaved={() => {
                    setBasicDirty(false);
                    handleUpdated();
                  }}
                />
              </div>
            ) : null}

            {tab === "academic" ? (
              <div
                role="tabpanel"
                id="student-edit-panel-academic"
                aria-labelledby="student-edit-tab-academic"
              >
                <AcademicInformationTab
                  key={`${context.student.id}:${context.currentEnrolment?.id ?? "none"}`}
                  context={context}
                  onDirtyChange={setAcademicDirty}
                  onSaved={(nextContext) => {
                    setAcademicDirty(false);
                    handleUpdated(nextContext);
                  }}
                />
              </div>
            ) : null}

            {tab === "documents" ? (
              <div
                role="tabpanel"
                id="student-edit-panel-documents"
                aria-labelledby="student-edit-tab-documents"
              >
                <DocumentsTab
                  context={context}
                  onContextUpdated={(nextContext) => {
                    handleUpdated(nextContext);
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </AcademicDialog>

      {guard.discardOpen ? (
        <AcademicDiscardChangesDialog
          onKeepEditing={guard.keepEditing}
          onDiscard={() => {
            setBasicDirty(false);
            setAcademicDirty(false);
            guard.discard();
          }}
        />
      ) : null}
    </>
  );
}

function BasicInformationTab({
  context,
  onDirtyChange,
  onSaved,
}: {
  context: StudentEditContext;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: () => void;
}) {
  const toast = useAcademicToast();
  const { student } = context;
  const [fullName, setFullName] = useState(student.full_name);
  const [mobile, setMobile] = useState(student.mobile ?? "");
  const [status, setStatus] = useState(student.status);
  const [result, setResult] = useState<PeopleActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty =
    fullName.trim() !== student.full_name.trim() ||
    mobile.trim() !== (student.mobile ?? "").trim() ||
    status !== student.status;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  function handleSubmit(formData: FormData) {
    startTransition(async () => {
      const next = await updateStudentAction(formData);
      setResult(next);
      if (next.ok) {
        toast.success("Basic information updated successfully.");
        onSaved();
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to save student changes."));
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-3 text-[12px] sm:grid-cols-3">
        <div>
          <span className="text-[var(--issm-muted)]">Institution</span>
          <p className="font-semibold text-[var(--issm-ink)]">{context.institutionName}</p>
        </div>
        <div>
          <span className="text-[var(--issm-muted)]">Current campus</span>
          <p className="font-semibold text-[var(--issm-ink)]">{context.currentCampusLabel}</p>
        </div>
        <div>
          <span className="text-[var(--issm-muted)]">Login account status</span>
          <p className="font-semibold text-[var(--issm-ink)]">
            {context.accountStatus ?? "Not provisioned"}
          </p>
        </div>
      </div>

      <form data-issm-confirm="save" action={handleSubmit} className="space-y-4">
        <input type="hidden" name="id" value={student.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            name="registerNumber"
            label="Register / roll number"
            error={result && !result.ok ? result.fieldErrors?.registerNumber : undefined}
          >
            <div className="relative">
              <input
                id="registerNumber"
                name="registerNumber"
                value={student.register_number}
                readOnly
                aria-readonly="true"
                className="flex h-10 w-full cursor-not-allowed rounded-md border border-input bg-[#f4f6fa] px-3 pr-8 text-sm text-[var(--issm-muted)]"
              />
              <Lock
                className="pointer-events-none absolute right-2.5 top-3 h-3.5 w-3.5 text-[var(--issm-muted)]"
                aria-hidden
              />
            </div>
            <p className="text-[11px] text-[var(--issm-muted)]">
              Locked after creation to preserve academic and handover traceability.
            </p>
          </Field>

          <Field
            name="officialEmail"
            label="Official email"
            error={result && !result.ok ? result.fieldErrors?.officialEmail : undefined}
          >
            <div className="relative">
              <input
                id="officialEmail"
                name="officialEmail"
                type="email"
                value={student.official_email}
                readOnly
                aria-readonly="true"
                className="flex h-10 w-full cursor-not-allowed rounded-md border border-input bg-[#f4f6fa] px-3 pr-8 text-sm text-[var(--issm-muted)]"
              />
              <Lock
                className="pointer-events-none absolute right-2.5 top-3 h-3.5 w-3.5 text-[var(--issm-muted)]"
                aria-hidden
              />
            </div>
            <p className="text-[11px] text-[var(--issm-muted)]">
              Account identifier linked to student login.
            </p>
          </Field>

          <Field
            name="fullName"
            label="Student name"
            error={result && !result.ok ? result.fieldErrors?.fullName : undefined}
          >
            <input
              id="fullName"
              name="fullName"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>

          <Field
            name="mobile"
            label="Mobile number (optional)"
            error={result && !result.ok ? result.fieldErrors?.mobile : undefined}
          >
            <input
              id="mobile"
              name="mobile"
              value={mobile}
              onChange={(event) => setMobile(event.target.value)}
              placeholder="e.g. 9876543210"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>

          <Field
            name="status"
            label="Student status"
            error={result && !result.ok ? result.fieldErrors?.status : undefined}
          >
            <select
              id="status"
              name="status"
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {STUDENT_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {STUDENT_STATUS_LABELS[item]}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[var(--issm-muted)]">
              Inactive, Completed, or Discontinued disables student portal login access.
            </p>
          </Field>
        </div>

        {result ? (
          <p
            role="status"
            className={cn("text-sm", result.ok ? "text-[var(--issm-green)]" : "text-destructive")}
          >
            {result.message}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
          <Button
            type="button"
            size="compact"
            variant="ghost"
            disabled={!dirty || pending}
            onClick={() => {
              setFullName(student.full_name);
              setMobile(student.mobile ?? "");
              setStatus(student.status);
              setResult(null);
            }}
          >
            Reset changes
          </Button>
          <ConfirmSubmitButton
            action="UPDATE"
            size="compact"
            pending={pending}
            disabled={!dirty || pending}
            recordLabel={student.full_name}
            confirmLabel="Save basic info"
          >
            <IssmPendingLabel pending={pending} label="Saving...">Save basic information</IssmPendingLabel>
          </ConfirmSubmitButton>
        </div>
      </form>
    </div>
  );
}

function AcademicInformationTab({
  context,
  onDirtyChange,
  onSaved,
}: {
  context: StudentEditContext;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (nextContext?: StudentEditContext) => void;
}) {
  const toast = useAcademicToast();
  const { student, currentEnrolment, academicOptions } = context;
  const today = new Date().toISOString().slice(0, 10);

  const [programmeId, setProgrammeId] = useState(currentEnrolment?.programmeId ?? "");
  const [batchId, setBatchId] = useState(currentEnrolment?.batchId ?? "");
  const [semesterId, setSemesterId] = useState(currentEnrolment?.semesterId ?? "");
  const [sectionId, setSectionId] = useState(currentEnrolment?.sectionId ?? "");
  const [specializationId, setSpecializationId] = useState(
    currentEnrolment?.specializationId ?? "",
  );
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [changeReason, setChangeReason] = useState("");
  const [result, setResult] = useState<{
    ok: boolean;
    message: string;
    fieldErrors?: Record<string, string>;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  const batches = useMemo(
    () =>
      (academicOptions?.batches ?? []).filter(
        (row) => !programmeId || row.programmeId === programmeId,
      ),
    [academicOptions, programmeId],
  );
  const semesters = useMemo(
    () =>
      (academicOptions?.semesters ?? []).filter(
        (row) => !programmeId || row.programmeId === programmeId,
      ),
    [academicOptions, programmeId],
  );
  const sections = useMemo(
    () =>
      (academicOptions?.sections ?? []).filter((row) => {
        if (batchId && row.batchId !== batchId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        return true;
      }),
    [academicOptions, batchId, semesterId],
  );
  const specializations = useMemo(
    () =>
      (academicOptions?.specializations ?? []).filter(
        (row) => !programmeId || row.programmeId === programmeId,
      ),
    [academicOptions, programmeId],
  );

  const selectedBatch = batches.find((row) => row.id === batchId);
  const selectedSemester = semesters.find((row) => row.id === semesterId);
  const specializationApplies = specializationAppliesForSemesterSequence(
    selectedSemester?.sequenceNo,
  );

  const placementChanged = currentEnrolment
    ? programmeId !== currentEnrolment.programmeId ||
      batchId !== currentEnrolment.batchId ||
      semesterId !== currentEnrolment.semesterId ||
      sectionId !== currentEnrolment.sectionId ||
      (specializationApplies ? specializationId : "") !==
        (currentEnrolment.specializationId ?? "")
    : Boolean(programmeId || batchId || semesterId || sectionId);

  useEffect(() => {
    onDirtyChange(placementChanged);
  }, [placementChanged, onDirtyChange]);

  const studentIsActive = student.status === "ACTIVE";
  const canSubmit =
    studentIsActive &&
    Boolean(academicOptions) &&
    Boolean(programmeId && batchId && semesterId && sectionId) &&
    (!specializationApplies || Boolean(specializationId)) &&
    placementChanged &&
    !pending;

  function handleSave(formData: FormData) {
    startTransition(async () => {
      const next = await saveStudentAcademicPlacementAction(formData);
      setResult(next);
      if (next.ok) {
        toast.success(next.message);
        setChangeReason("");
        onSaved(next.context);
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to save academic placement."));
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-3 text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-[var(--issm-ink)]">Current Academic Enrolment</p>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
              currentEnrolment
                ? "bg-[var(--issm-success-soft)] text-[var(--issm-green)]"
                : "bg-[var(--issm-warning-soft)] text-[var(--issm-amber)]",
            )}
          >
            {currentEnrolment ? "ACTIVE" : "NOT ASSIGNED"}
          </span>
        </div>

        {currentEnrolment ? (
          <div className="mt-2 grid gap-2 text-[12px] sm:grid-cols-3">
            <p>
              <span className="text-[var(--issm-muted)]">Institution</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">{context.institutionName}</span>
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Campus</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">
                {currentEnrolment.sectionCampusLabel ?? context.currentCampusLabel}
              </span>
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Academic Year</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">
                {currentEnrolment.academicYearLabel ?? "—"}
              </span>
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Programme</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">
                {currentEnrolment.programmeCode} — {currentEnrolment.programmeName}
              </span>
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Batch</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">
                {currentEnrolment.batchName}
              </span>
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Semester / Section</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">
                {currentEnrolment.semesterName} · {currentEnrolment.sectionName}
              </span>
            </p>
            {currentEnrolment.specializationName ? (
              <p>
                <span className="text-[var(--issm-muted)]">Specialization</span>
                <br />
                <span className="font-medium text-[var(--issm-ink)]">
                  {currentEnrolment.specializationName}
                </span>
              </p>
            ) : null}
            <p>
              <span className="text-[var(--issm-muted)]">Effective from</span>
              <br />
              <span className="font-medium text-[var(--issm-ink)]">
                {formatStudentDate(currentEnrolment.effectiveFrom)}
              </span>
            </p>
          </div>
        ) : (
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            No active enrolment exists yet. Select Programme, Batch, Semester, and Section below to
            assign this student.
          </p>
        )}
      </div>

      {!studentIsActive ? (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-[var(--issm-warning-soft)] px-3 py-2 text-[12px] text-[var(--issm-amber)]"
        >
          Academic placement can only be assigned or progressed while the student status is{" "}
          <strong>Active</strong>. Update status on Tab 1 first if this student should be active.
        </div>
      ) : null}

      {context.campusScopeMessage ? (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-[var(--issm-warning-soft)] px-3 py-2 text-[12px] text-[var(--issm-amber)]"
        >
          {context.campusScopeMessage}
        </div>
      ) : null}

      {currentEnrolment && studentIsActive ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[12px] text-[var(--issm-muted)]">
          Updating placement closes the current enrolment on the effective date and preserves
          historical attendance, marks, and assessment records.
        </div>
      ) : null}

      {academicOptions ? (
        <form data-issm-confirm="save" action={handleSave} className="space-y-4">
          <input type="hidden" name="studentProfileId" value={student.id} />
          <input type="hidden" name="mode" value={currentEnrolment ? "progress" : "assign"} />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="programmeId"
              label="Programme"
              error={result && !result.ok ? result.fieldErrors?.programmeId : undefined}
            >
              <select
                id="programmeId"
                name="programmeId"
                required
                disabled={!studentIsActive}
                value={programmeId}
                onChange={(event) => {
                  const next = event.target.value;
                  setProgrammeId(next);
                  setBatchId("");
                  setSemesterId("");
                  setSectionId("");
                  setSpecializationId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">Select programme…</option>
                {academicOptions.programmes.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              name="batchId"
              label="Academic batch"
              error={result && !result.ok ? result.fieldErrors?.batchId : undefined}
            >
              <select
                id="batchId"
                name="batchId"
                required
                disabled={!studentIsActive || !programmeId}
                value={batchId}
                onChange={(event) => {
                  setBatchId(event.target.value);
                  setSectionId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">{programmeId ? "Select batch…" : "Select a programme first"}</option>
                {batches.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              {selectedBatch?.academicYearLabel ? (
                <p className="text-[11px] text-[var(--issm-muted)]">
                  Academic Year: {selectedBatch.academicYearLabel}
                </p>
              ) : null}
            </Field>

            <Field
              name="semesterId"
              label="Current semester"
              error={result && !result.ok ? result.fieldErrors?.semesterId : undefined}
            >
              <select
                id="semesterId"
                name="semesterId"
                required
                disabled={!studentIsActive || !programmeId}
                value={semesterId}
                onChange={(event) => {
                  setSemesterId(event.target.value);
                  setSectionId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {programmeId ? "Select semester…" : "Select a programme first"}
                </option>
                {semesters.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              name="sectionId"
              label="Section"
              error={result && !result.ok ? result.fieldErrors?.sectionId : undefined}
            >
              <select
                id="sectionId"
                name="sectionId"
                required
                disabled={!studentIsActive || !batchId || !semesterId}
                value={sectionId}
                onChange={(event) => setSectionId(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {batchId && semesterId
                    ? sections.length === 0
                      ? "No sections found for batch/semester"
                      : "Select section…"
                    : "Select batch and semester first"}
                </option>
                {sections.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            {specializationApplies ? (
              <div className="sm:col-span-2">
                <Field
                  name="specializationId"
                  label={specializationFieldLabel(true)}
                  error={result && !result.ok ? result.fieldErrors?.specializationId : undefined}
                >
                  <select
                    id="specializationId"
                    name="specializationId"
                    required
                    disabled={!studentIsActive || !programmeId}
                    value={specializationId}
                    onChange={(event) => setSpecializationId(event.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
                  >
                    <option value="">Select specialization…</option>
                    {specializations.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[var(--issm-muted)]">
                    {specializationHelperText(true)}
                  </p>
                </Field>
              </div>
            ) : (
              <div className="sm:col-span-2 rounded-md border border-dashed border-[var(--issm-line)] px-3 py-2">
                <input type="hidden" name="specializationId" value="" />
                <p className="text-[12px] font-medium text-[var(--issm-ink)]">
                  {specializationFieldLabel(false)}
                </p>
                <p className="text-[11px] text-[var(--issm-muted)]">
                  {specializationHelperText(false)}
                </p>
              </div>
            )}

            <Field
              name="effectiveFrom"
              label="Effective from"
              error={result && !result.ok ? result.fieldErrors?.effectiveFrom : undefined}
            >
              <input
                id="effectiveFrom"
                name="effectiveFrom"
                type="date"
                required
                disabled={!studentIsActive}
                value={effectiveFrom}
                onChange={(event) => setEffectiveFrom(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              />
            </Field>

            <Field
              name="changeReason"
              label="Change reason (optional)"
              error={result && !result.ok ? result.fieldErrors?.changeReason : undefined}
            >
              <input
                id="changeReason"
                name="changeReason"
                disabled={!studentIsActive}
                value={changeReason}
                onChange={(event) => setChangeReason(event.target.value)}
                placeholder="e.g. Semester promotion or section update"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              />
            </Field>
          </div>

          {result ? (
            <p
              role="status"
              className={cn("text-sm", result.ok ? "text-[var(--issm-green)]" : "text-destructive")}
            >
              {result.message}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
            <Link
              href={`/academics/admin/students/${student.id}/academic`}
              className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
            >
              Open full Academic Record page
            </Link>
            <ConfirmSubmitButton
              action="UPDATE"
              size="compact"
              pending={pending}
              disabled={!canSubmit}
              recordLabel={student.full_name}
              confirmLabel={currentEnrolment ? "Update academic placement" : "Assign placement"}
            >
              {pending
                ? "Saving..."
                : currentEnrolment
                  ? "Save academic placement"
                  : "Assign initial placement"}
            </ConfirmSubmitButton>
          </div>
        </form>
      ) : null}

      <div className="rounded-md border border-[var(--issm-line)] p-3">
        <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
          Assigned Subjects / Courses ({context.currentSubjects.length})
        </p>
        <p className="text-[12px] text-[var(--issm-muted)]">
          Subjects configured for the student&apos;s current programme and semester.
        </p>
        {context.currentSubjects.length === 0 ? (
          <p className="mt-2 text-[12px] text-[var(--issm-muted)]">
            No active subjects mapped to this student&apos;s current placement yet.
          </p>
        ) : (
          <div className="mt-2 academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table min-w-[480px]">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Subject</th>
                  <th>Assigned Faculty</th>
                </tr>
              </thead>
              <tbody>
                {context.currentSubjects.map((subj) => (
                  <tr key={subj.id}>
                    <td className="font-medium">{subj.code}</td>
                    <td>{subj.name}</td>
                    <td>
                      {subj.facultyName
                        ? subj.facultyEmployeeId
                          ? `${subj.facultyName} (${subj.facultyEmployeeId})`
                          : subj.facultyName
                        : "Not assigned yet"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function DocumentsTab({
  context,
  onContextUpdated,
}: {
  context: StudentEditContext;
  onContextUpdated: (nextContext: StudentEditContext) => void;
}) {
  const toast = useAcademicToast();
  const { student, documents, complianceSubmissions, canUploadDocuments } = context;
  const [uploadOpen, setUploadOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<AcademicDocumentMetadata | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    subtitle: string;
    fileName: string;
    mimeType: string;
    byteSize: number;
    createdAt: string;
    status: string;
    description?: string | null;
    signedUrl: string | null;
  } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AcademicDocumentMetadata | null>(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadCategory, setUploadCategory] = useState<AcademicDocumentCategory | "">("");
  const [uploadDescription, setUploadDescription] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function openSignedUrl(documentId: string, mode: "download" | "preview", doc?: AcademicDocumentMetadata) {
    startTransition(async () => {
      const res = await getStudentDocumentSignedUrlAction(documentId);
      if (!res.ok) {
        toast.error(academicFeedbackMessage(res.message, "Document access is unavailable."));
        return;
      }
      if (mode === "download") {
        window.open(res.url, "_blank", "noopener,noreferrer");
        return;
      }
      if (doc) {
        setPreviewDoc({
          title: doc.title,
          subtitle: ACADEMIC_DOCUMENT_CATEGORY_LABELS[doc.category] ?? doc.category,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          byteSize: doc.byteSize,
          createdAt: doc.createdAt,
          status: ACADEMIC_DOCUMENT_STATUS_LABELS[doc.status] ?? doc.status,
          description: doc.description,
          signedUrl: res.url,
        });
      }
    });
  }

  function handleUploadSubmit(formData: FormData) {
    startTransition(async () => {
      setStatusMessage(null);
      formData.set("ownerType", "STUDENT");
      formData.set("ownerProfileId", student.id);
      const res = replaceTarget
        ? await replaceStudentDocumentInEditorAction(formData)
        : await uploadStudentDocumentInEditorAction(formData);
      if (res.ok) {
        toast.success(res.message);
        setStatusMessage(res.message);
        setUploadOpen(false);
        setReplaceTarget(null);
        setUploadTitle("");
        setUploadCategory("");
        setUploadDescription("");
        if (res.context) onContextUpdated(res.context);
      } else {
        const msg = academicFeedbackMessage(res.message, "Unable to upload document.");
        setStatusMessage(msg);
        toast.error(msg);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] px-3 py-2">
        <div className="text-[12px] text-[var(--issm-muted)]">
          Files are stored in the private Academic Documents bucket and accessed via time-limited
          signed URLs. Max {ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB} MB · PDF / JPEG / PNG.
        </div>
        <div className="flex flex-wrap gap-2">
          {canUploadDocuments ? (
            <Button
              type="button"
              size="compact"
              onClick={() => {
                setReplaceTarget(null);
                setUploadTitle("");
                setUploadCategory("");
                setUploadDescription("");
                setStatusMessage(null);
                setUploadOpen((prev) => !prev);
              }}
            >
              {uploadOpen && !replaceTarget ? "Close Upload" : "Upload Document"}
            </Button>
          ) : null}
        </div>
      </div>

      {!canUploadDocuments ? (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-[var(--issm-warning-soft)] px-3 py-2 text-[12px] text-[var(--issm-amber)]"
        >
          Document uploads and replacements require the student status to be <strong>Active</strong>.
          Existing files remain viewable below.
        </div>
      ) : null}

      {uploadOpen || replaceTarget ? (
        <form
          data-issm-confirm="save"
          action={handleUploadSubmit}
          className="space-y-3 rounded-md border border-[var(--issm-brand)]/40 bg-white p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
              {replaceTarget
                ? `Replace Document: ${replaceTarget.title}`
                : "Upload Student Document"}
            </p>
            <Button
              type="button"
              size="row"
              variant="ghost"
              onClick={() => {
                setUploadOpen(false);
                setReplaceTarget(null);
                setStatusMessage(null);
              }}
            >
              Cancel
            </Button>
          </div>

          {replaceTarget ? (
            <input type="hidden" name="previousDocumentId" value={replaceTarget.id} />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field name="title" label="Document title">
              <input
                id="title"
                name="title"
                required
                value={uploadTitle}
                onChange={(event) => setUploadTitle(event.target.value)}
                placeholder="e.g. Semester 1 Marksheet"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              />
            </Field>
            <Field name="category" label="Category">
              <select
                id="category"
                name="category"
                required
                value={uploadCategory}
                onChange={(event) =>
                  setUploadCategory(event.target.value as AcademicDocumentCategory)
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              >
                <option value="" disabled>
                  Select category…
                </option>
                {STUDENT_DOCUMENT_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="description" label="Description (optional)">
              <input
                id="description"
                name="description"
                value={uploadDescription}
                onChange={(event) => setUploadDescription(event.target.value)}
                placeholder="Notes or document reference"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              />
            </Field>
            <Field name="file" label="File (PDF, JPEG, PNG · max 5 MB)">
              <input
                id="file"
                name="file"
                type="file"
                required
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1.5 text-[12px]"
              />
            </Field>
          </div>

          {statusMessage ? (
            <p role="status" className="text-[12px] text-[var(--issm-muted)]">
              {statusMessage}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="submit" size="compact" disabled={pending}>
              {pending
                ? "Uploading…"
                : replaceTarget
                  ? "Upload Replacement"
                  : "Upload Document"}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="space-y-2">
        <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
          Academic Documents ({documents.length})
        </p>
        {documents.length === 0 ? (
          <div className="rounded-md border border-dashed border-[var(--issm-line)] p-4 text-[13px] text-[var(--issm-muted)]">
            No academic documents have been uploaded for this student yet.
          </div>
        ) : (
          <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table min-w-[760px]">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>File</th>
                  <th>Uploaded</th>
                  <th>Status</th>
                  <th className="academic-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <p className="font-medium text-[var(--issm-ink)]">{doc.title}</p>
                      {doc.description ? (
                        <p className="text-[11px] text-[var(--issm-muted)]">{doc.description}</p>
                      ) : null}
                    </td>
                    <td>{ACADEMIC_DOCUMENT_CATEGORY_LABELS[doc.category] ?? doc.category}</td>
                    <td>
                      <span>{doc.fileName}</span>
                      <span className="ml-1.5 text-[11px] text-[var(--issm-muted)]">
                        ({fileKindLabel(doc.mimeType, doc.fileName)} · {formatByteSize(doc.byteSize)})
                      </span>
                    </td>
                    <td className="whitespace-nowrap">{formatStudentDate(doc.createdAt)}</td>
                    <td>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          doc.status === "ACTIVE"
                            ? "bg-[var(--issm-success-soft)] text-[var(--issm-green)]"
                            : "bg-[#eef1f7] text-[var(--issm-muted)]",
                        )}
                      >
                        {ACADEMIC_DOCUMENT_STATUS_LABELS[doc.status]}
                      </span>
                    </td>
                    <td className="academic-col-actions">
                      <AcademicIconActions>
                        <AcademicIconAction
                          label={`View ${doc.title}`}
                          icon="view"
                          data-action="VIEW"
                          data-record-id={doc.id}
                          disabled={pending}
                          onClick={() => openSignedUrl(doc.id, "preview", doc)}
                        />
                        <AcademicIconAction
                          label={`Download ${doc.title}`}
                          icon="download"
                          data-action="DOWNLOAD"
                          data-record-id={doc.id}
                          disabled={pending}
                          onClick={() => openSignedUrl(doc.id, "download")}
                        />
                        {doc.status === "ACTIVE" && canUploadDocuments ? (
                          <AcademicIconAction
                            label={`Replace ${doc.title}`}
                            icon="replace"
                            data-action="REPLACE"
                            data-record-id={doc.id}
                            disabled={pending}
                            onClick={() => {
                              setUploadOpen(false);
                              setReplaceTarget(doc);
                              setUploadTitle(doc.title);
                              setUploadCategory(doc.category);
                              setUploadDescription(doc.description ?? "");
                              setStatusMessage(null);
                            }}
                          />
                        ) : null}
                        {doc.status === "ACTIVE" ? (
                          <AcademicIconAction
                            label={`Delete ${doc.title}`}
                            icon="delete"
                            data-action="REMOVE"
                            data-record-id={doc.id}
                            disabled={pending}
                            onClick={() => setArchiveTarget(doc)}
                          />
                        ) : null}
                      </AcademicIconActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--issm-line)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
            Required Compliance Submissions ({complianceSubmissions.length})
          </p>
          <Link
            href="/academics/admin/documents"
            className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
          >
            Open Document Compliance Hub
          </Link>
        </div>
        {complianceSubmissions.length === 0 ? (
          <p className="text-[12px] text-[var(--issm-muted)]">
            No student compliance checklist submissions recorded yet.
          </p>
        ) : (
          <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table min-w-[680px]">
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>File</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Uploaded</th>
                  <th className="academic-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {complianceSubmissions.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <p className="font-medium text-[var(--issm-ink)]">{sub.requirementTitle}</p>
                      {sub.reviewReason ? (
                        <p className="text-[11px] text-[var(--issm-muted)]">
                          Note: {sub.reviewReason}
                        </p>
                      ) : null}
                    </td>
                    <td>
                      {sub.originalFileName} ({formatByteSize(sub.fileSizeBytes)})
                    </td>
                    <td>v{sub.version}</td>
                    <td>{ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[sub.status] ?? sub.status}</td>
                    <td className="whitespace-nowrap">{formatStudentDate(sub.uploadedAt)}</td>
                    <td className="academic-col-actions">
                      <AcademicIconActions>
                        <AcademicIconAction
                          label={`View ${sub.requirementTitle}`}
                          icon="view"
                          data-action="VIEW"
                          data-record-id={sub.id}
                          disabled={pending}
                          onClick={() => {
                            startTransition(async () => {
                              const res = await getStudentComplianceSubmissionSignedUrlAction(sub.id);
                              if (res.ok) {
                                window.open(res.url, "_blank", "noopener,noreferrer");
                              } else {
                                toast.error(
                                  academicFeedbackMessage(
                                    res.message,
                                    "Download is unavailable for this submission.",
                                  ),
                                );
                              }
                            });
                          }}
                        />
                        <AcademicIconAction
                          label={`Download ${sub.requirementTitle}`}
                          icon="download"
                          data-action="DOWNLOAD"
                          data-record-id={sub.id}
                          disabled={pending}
                          onClick={() => {
                            startTransition(async () => {
                              const res = await getStudentComplianceSubmissionSignedUrlAction(sub.id);
                              if (res.ok) {
                                window.open(res.url, "_blank", "noopener,noreferrer");
                              } else {
                                toast.error(
                                  academicFeedbackMessage(
                                    res.message,
                                    "Download is unavailable for this submission.",
                                  ),
                                );
                              }
                            });
                          }}
                        />
                      </AcademicIconActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewDoc ? (
        <AcademicDialog
          title={previewDoc.title}
          subtitle={previewDoc.subtitle}
          size="lg"
          onClose={() => setPreviewDoc(null)}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => setPreviewDoc(null)}
              >
                Close
              </Button>
              {previewDoc.signedUrl ? (
                <Button
                  type="button"
                  size="compact"
                  onClick={() =>
                    window.open(previewDoc.signedUrl!, "_blank", "noopener,noreferrer")
                  }
                >
                  Open in new tab
                </Button>
              ) : null}
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <dl className="grid gap-3 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-3 text-[12px] sm:grid-cols-3">
              <div>
                <dt className="text-[var(--issm-muted)]">File</dt>
                <dd className="font-medium text-[var(--issm-ink)]">{previewDoc.fileName}</dd>
              </div>
              <div>
                <dt className="text-[var(--issm-muted)]">Type / Size</dt>
                <dd className="font-medium text-[var(--issm-ink)]">
                  {fileKindLabel(previewDoc.mimeType, previewDoc.fileName)} ·{" "}
                  {formatByteSize(previewDoc.byteSize)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--issm-muted)]">Status / Uploaded</dt>
                <dd className="font-medium text-[var(--issm-ink)]">
                  {previewDoc.status} · {formatStudentDate(previewDoc.createdAt)}
                </dd>
              </div>
            </dl>
            {previewDoc.signedUrl && previewDoc.mimeType.startsWith("image/") ? (
              <div className="overflow-hidden rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewDoc.signedUrl}
                  alt={previewDoc.title}
                  className="mx-auto max-h-[420px] rounded object-contain"
                />
              </div>
            ) : previewDoc.signedUrl && previewDoc.mimeType === "application/pdf" ? (
              <iframe
                src={previewDoc.signedUrl}
                title={previewDoc.title}
                className="h-[460px] w-full rounded-md border border-[var(--issm-line)]"
              />
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}

      {archiveTarget ? (
        <AcademicConfirmDialog
          title="Remove document?"
          message={`"${archiveTarget.title}" will be archived and removed from the active document list. Storage history is preserved for audit compliance.`}
          confirmLabel="Remove"
          destructive
          pending={pending}
          onClose={() => setArchiveTarget(null)}
          onConfirm={async () => {
            const res = await archiveStudentDocumentInEditorAction(student.id, archiveTarget.id);
            setArchiveTarget(null);
            if (res.ok) {
              toast.success(res.message);
              if (res.context) onContextUpdated(res.context);
            } else {
              toast.error(academicFeedbackMessage(res.message, "Unable to remove document."));
            }
          }}
        />
      ) : null}
    </div>
  );
}
