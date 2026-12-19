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
  batchesForSchedulingYear,
  resolveUniqueBatchForAcademicYear,
} from "@/lib/academic-scheduling";
import {
  fileKindLabel,
  formatByteSize,
  formatStudentDate,
} from "@/lib/academic/student-record-helpers";
import { cn } from "@/lib/utils";
import { updateStudentAction, type PeopleActionResult } from "@/server/actions/students";
import { SectionFacultyAllocationFields } from "@/components/academic/section-faculty-allocation-fields";
import {
  archiveStudentDocumentInEditorAction,
  getStudentComplianceSubmissionSignedUrlAction,
  getStudentDocumentSignedUrlAction,
  loadStudentEditContextAction,
  loadStudentFacultyMentoringPreviewAction,
  replaceStudentDocumentInEditorAction,
  saveStudentAcademicPlacementAction,
  saveStudentFacultyMentoringAction,
  uploadStudentDocumentInEditorAction,
} from "@/server/actions/student-workspace";
import type { StudentFacultyMentoringPreview } from "@/types/student-workspace";
import {
  ACADEMIC_DOCUMENT_CATEGORY_LABELS,
  ACADEMIC_DOCUMENT_STATUS_LABELS,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  type AcademicDocumentCategory,
  type AcademicDocumentMetadata,
} from "@/types/academic-documents";
import {
  ACADEMIC_COMPLIANCE_CATEGORIES,
  ACADEMIC_COMPLIANCE_CATEGORY_LABELS,
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS,
  type AcademicComplianceCategory,
} from "@/types/academic-document-compliance";
import { upsertAcademicDocumentRequirementAction } from "@/server/actions/academic-document-compliance";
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
  const [academicYearId, setAcademicYearId] = useState(currentEnrolment?.academicYearId ?? "");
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

  const academicYears = useMemo(() => {
    const allYears = academicOptions?.academicYears ?? [];
    const batches = academicOptions?.batches ?? [];
    if (!programmeId) return allYears;
    const yearIds = new Set(
      batches
        .filter((row) => row.programmeId === programmeId && row.academicYearId)
        .map((row) => row.academicYearId as string),
    );
    const linked = allYears.filter((year) => yearIds.has(year.id));
    return linked.length > 0 ? linked : allYears;
  }, [academicOptions, programmeId]);

  const batchResolution = useMemo(() => {
    if (!programmeId || !academicYearId || !academicOptions) {
      return null;
    }
    return resolveUniqueBatchForAcademicYear(
      academicOptions.batches,
      programmeId,
      academicYearId,
    );
  }, [academicOptions, programmeId, academicYearId]);

  const batchId =
    (batchResolution?.ok ? batchResolution.batchId : "") ||
    (currentEnrolment &&
    programmeId === currentEnrolment.programmeId &&
    (!academicYearId || academicYearId === (currentEnrolment.academicYearId ?? ""))
      ? currentEnrolment.batchId
      : "");
  const cohortMatches =
    programmeId && academicYearId && academicOptions
      ? batchesForSchedulingYear(academicOptions.batches, programmeId, academicYearId)
      : [];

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
        if (academicYearId && row.academicYearId && row.academicYearId !== academicYearId) {
          return false;
        }
        return true;
      }),
    [academicOptions, batchId, semesterId, academicYearId],
  );
  const specializations = useMemo(
    () =>
      (academicOptions?.specializations ?? []).filter(
        (row) => !programmeId || row.programmeId === programmeId,
      ),
    [academicOptions, programmeId],
  );

  const selectedSemester = semesters.find((row) => row.id === semesterId);
  const specializationApplies = specializationAppliesForSemesterSequence(
    selectedSemester?.sequenceNo,
  );

  const placementChanged = currentEnrolment
    ? programmeId !== currentEnrolment.programmeId ||
      batchId !== currentEnrolment.batchId ||
      (academicYearId || "") !== (currentEnrolment.academicYearId ?? "") ||
      semesterId !== currentEnrolment.semesterId ||
      sectionId !== currentEnrolment.sectionId ||
      (specializationApplies ? specializationId : "") !==
        (currentEnrolment.specializationId ?? "")
    : Boolean(programmeId || academicYearId || semesterId || sectionId);

  useEffect(() => {
    onDirtyChange(placementChanged);
  }, [placementChanged, onDirtyChange]);

  const studentIsActive = student.status === "ACTIVE";
  const mappingError =
    programmeId && academicYearId && batchResolution && !batchResolution.ok
      ? batchResolution.reason === "missing"
        ? "No programme cohort is linked to this Academic Year on the active campus. Use Academic Setup → Academic Years → Link programme for this year and programme."
        : `Multiple cohorts (${batchResolution.count}) are linked to this Academic Year. Resolve the duplicate programme–year mapping in Academic Setup before assigning placement.`
      : null;
  const canSubmit =
    studentIsActive &&
    Boolean(academicOptions) &&
    Boolean(programmeId && academicYearId && batchId && semesterId && sectionId) &&
    !mappingError &&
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
            No active enrolment exists yet. Select Programme, Academic Year, Semester, and Section
            below to assign this student.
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

      <div className="space-y-4 pb-10">
      {academicOptions ? (
        <form data-issm-confirm="save" action={handleSave} className="space-y-4">
          <p className="text-[14px] font-bold text-[var(--issm-navy)]">Academic Information</p>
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
                  setAcademicYearId("");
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
              name="academicYearId"
              label="Academic Year"
              error={
                mappingError ??
                (result && !result.ok
                  ? result.fieldErrors?.academicYearId || result.fieldErrors?.batchId
                  : undefined)
              }
            >
              <select
                id="academicYearId"
                name="academicYearId"
                required
                disabled={!studentIsActive || !programmeId}
                value={academicYearId}
                onChange={(event) => {
                  setAcademicYearId(event.target.value);
                  setSectionId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {programmeId ? "Select academic year…" : "Select a programme first"}
                </option>
                {academicYears.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <input type="hidden" name="batchId" value={batchId} />
              {programmeId && academicYearId && !mappingError && batchId ? (
                <p className="text-[11px] text-[var(--issm-muted)]">
                  Linked cohort resolved for this programme and academic year.
                </p>
              ) : null}
              {programmeId && academicYearId && mappingError ? (
                <p className="text-[11px] text-destructive">
                  {mappingError}{" "}
                  <Link
                    href="/academics/admin/academic?tab=academic-years"
                    className="font-semibold underline"
                  >
                    Open Academic Years
                  </Link>
                </p>
              ) : null}
              {programmeId && academicYearId && cohortMatches.length === 0 ? (
                <p className="text-[11px] text-[var(--issm-muted)]">
                  Available academic years come from Academic Setup for this campus.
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
                disabled={!studentIsActive || !programmeId || !academicYearId || !batchId}
                value={semesterId}
                onChange={(event) => {
                  setSemesterId(event.target.value);
                  setSectionId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {programmeId && academicYearId && batchId
                    ? "Select semester…"
                    : "Select programme and academic year first"}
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
                      ? "No sections found for this academic year and semester"
                      : "Select section…"
                    : "Select academic year and semester first"}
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

      <FacultyMentoringSection
        context={context}
        programmeId={programmeId}
        batchId={batchId}
        semesterId={semesterId}
        sectionId={sectionId}
        mappingOk={Boolean(batchId && !mappingError)}
        studentIsActive={studentIsActive}
        onHouseSaved={onSaved}
      />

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
  const [requestOpen, setRequestOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState("");
  const [reqCategory, setReqCategory] = useState<AcademicComplianceCategory>("STUDENT_CERTIFICATE");
  const [reqDescription, setReqDescription] = useState("");
  const [reqDueAt, setReqDueAt] = useState("");
  const [reqStatusMessage, setReqStatusMessage] = useState<string | null>(null);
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

  function handleRequestSubmit(formData: FormData) {
    startTransition(async () => {
      setReqStatusMessage(null);
      formData.set("studentProfileId", student.id);
      if (context.currentCampusId) formData.set("campusId", context.currentCampusId);
      formData.set("requirementLevel", "REQUIRED");
      const res = await upsertAcademicDocumentRequirementAction(formData);
      if (res.ok) {
        toast.success(`Document request sent to ${student.full_name}.`);
        setReqStatusMessage(`Document request sent to ${student.full_name}.`);
        setRequestOpen(false);
        setReqTitle("");
        setReqDescription("");
        setReqDueAt("");
      } else {
        const msg = academicFeedbackMessage(res.message, "Unable to create document request.");
        setReqStatusMessage(msg);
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
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => {
                  setUploadOpen(false);
                  setReplaceTarget(null);
                  setReqStatusMessage(null);
                  setRequestOpen((prev) => !prev);
                }}
              >
                {requestOpen ? "Close Request" : "Request Document"}
              </Button>
              <Button
                type="button"
                size="compact"
                onClick={() => {
                  setRequestOpen(false);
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
            </>
          ) : null}
        </div>
      </div>

      {requestOpen ? (
        <form
          action={handleRequestSubmit}
          className="space-y-3 rounded-md border border-[var(--issm-brand)]/40 bg-white p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
              Request Personal Document from {student.full_name}
            </p>
            <Button
              type="button"
              size="row"
              variant="ghost"
              onClick={() => {
                setRequestOpen(false);
                setReqStatusMessage(null);
              }}
            >
              Cancel
            </Button>
          </div>
          <p className="text-[12px] text-[var(--issm-muted)]">
            This request targets only <strong>{student.full_name}</strong> ({student.register_number}).
            Only this student will be notified and asked to upload.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field name="reqTitle" label="Document title">
              <input
                id="reqTitle"
                name="title"
                required
                value={reqTitle}
                onChange={(event) => setReqTitle(event.target.value)}
                placeholder="e.g. Provisional Degree Certificate"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              />
            </Field>
            <Field name="reqCategory" label="Category">
              <select
                id="reqCategory"
                name="category"
                required
                value={reqCategory}
                onChange={(event) =>
                  setReqCategory(event.target.value as AcademicComplianceCategory)
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              >
                {ACADEMIC_COMPLIANCE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {ACADEMIC_COMPLIANCE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="reqDescription" label="Instructions (optional)">
              <input
                id="reqDescription"
                name="description"
                value={reqDescription}
                onChange={(event) => setReqDescription(event.target.value)}
                placeholder="Clear instructions for the student"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              />
            </Field>
            <Field name="reqDueAt" label="Deadline (optional)">
              <input
                id="reqDueAt"
                name="dueAt"
                type="date"
                value={reqDueAt}
                onChange={(event) => setReqDueAt(event.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-[13px]"
              />
            </Field>
          </div>
          {reqStatusMessage ? (
            <p role="status" className="text-[12px] text-[var(--issm-muted)]">
              {reqStatusMessage}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Sending Request…" : "Send Document Request"}
            </Button>
          </div>
        </form>
      ) : null}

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

function filterFacultyOptions(
  options: Array<{ userId: string; fullName: string; employeeId: string | null }>,
  query: string,
) {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((row) => {
    const hay = `${row.fullName} ${row.employeeId ?? ""}`.toLowerCase();
    return hay.includes(q);
  });
}

function FacultyMentoringSection({
  context,
  programmeId,
  batchId,
  semesterId,
  sectionId,
  mappingOk,
  studentIsActive,
  onHouseSaved,
}: {
  context: StudentEditContext;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  mappingOk: boolean;
  studentIsActive: boolean;
  onHouseSaved: (nextContext?: StudentEditContext) => void;
}) {
  const toast = useAcademicToast();
  const [preview, setPreview] = useState<StudentFacultyMentoringPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewPending, setPreviewPending] = useState(false);
  const [classTeacherUserId, setClassTeacherUserId] = useState("");
  const [houseId, setHouseId] = useState(context.currentHouseId ?? "");
  const [mentorUserId, setMentorUserId] = useState(context.currentMentorUserId ?? "");
  const facultyQuery = "";
  const houseQuery = "";
  const mentorQuery = "";
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "classTeacher" }
    | { kind: "mentor" }
    | { kind: "bundle"; saveClassTeacher: boolean; saveHouse: boolean; saveMentor: boolean }
    | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setHouseId(context.currentHouseId ?? "");
      setMentorUserId(context.currentMentorUserId ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [context.currentHouseId, context.currentMentorUserId]);

  useEffect(() => {
    let cancelled = false;
    if (!mappingOk || !programmeId || !batchId || !semesterId || !sectionId) {
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setPreview(null);
        setPreviewError(null);
        setClassTeacherUserId("");
      });
      return () => {
        cancelled = true;
      };
    }
    void Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setPreviewPending(true);
        setPreviewError(null);
        return loadStudentFacultyMentoringPreviewAction({
          studentProfileId: context.student.id,
          programmeId,
          batchId,
          semesterId,
          sectionId,
        });
      })
      .then((res) => {
        if (cancelled || !res) return;
        setPreviewPending(false);
        if (res.ok) {
          setPreview(res.data);
          setPreviewError(null);
          setClassTeacherUserId(res.data.classTeacherUserId ?? "");
          if (!houseId && res.data.currentHouseId) {
            setHouseId(res.data.currentHouseId);
          }
          if (!mentorUserId && res.data.currentMentorUserId) {
            setMentorUserId(res.data.currentMentorUserId);
          }
        } else {
          setPreview(null);
          setPreviewError(res.message);
        }
      });
    return () => {
      cancelled = true;
    };
    // Intentionally omit houseId/mentorUserId — only reload when placement keys change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mappingOk, programmeId, batchId, semesterId, sectionId, context.student.id]);

  const houses = preview?.houses?.length ? preview.houses : context.houseOptions ?? [];
  const facultyOptions = preview?.facultyOptions ?? [];
  const selectedHouse = houses.find((row) => row.id === houseId) ?? null;
  const currentClassTeacherUserId = preview?.classTeacherUserId ?? "";
  const currentMentorForHouse =
    selectedHouse?.mentorUserId ??
    (houseId && houseId === context.currentHouseId ? context.currentMentorUserId : null) ??
    "";

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (!houseId) {
        setMentorUserId("");
        return;
      }
      if (selectedHouse?.mentorUserId) {
        setMentorUserId(selectedHouse.mentorUserId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [houseId, selectedHouse?.mentorUserId]);

  const filteredFaculty = filterFacultyOptions(facultyOptions, facultyQuery);
  const filteredHouses = houses.filter((row) => {
    const q = houseQuery.trim().toLowerCase();
    if (!q) return true;
    return `${row.label} ${row.mentorName ?? ""}`.toLowerCase().includes(q);
  });
  const filteredMentors = filterFacultyOptions(facultyOptions, mentorQuery);

  const classTeacherChanged =
    Boolean(classTeacherUserId) && classTeacherUserId !== currentClassTeacherUserId;
  const houseChanged = Boolean(houseId) && houseId !== (context.currentHouseId ?? "");
  const mentorChanged =
    Boolean(houseId) &&
    Boolean(mentorUserId) &&
    mentorUserId !== (currentMentorForHouse || "");

  const canSave =
    studentIsActive &&
    mappingOk &&
    Boolean(sectionId) &&
    (classTeacherChanged || houseChanged || mentorChanged) &&
    !pending &&
    !previewPending;

  function runSave(flags: {
    saveClassTeacher: boolean;
    saveHouse: boolean;
    saveMentor: boolean;
  }) {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("studentProfileId", context.student.id);
      if (context.currentCampusId) formData.set("campusId", context.currentCampusId);
      formData.set("sectionId", sectionId);
      formData.set("classTeacherUserId", classTeacherUserId);
      formData.set("houseId", houseId);
      formData.set("mentorHouseId", houseId);
      formData.set("mentorUserId", mentorUserId);
      formData.set("reason", "Updated from student academic editor");
      formData.set("saveClassTeacher", flags.saveClassTeacher ? "1" : "0");
      formData.set("saveHouse", flags.saveHouse ? "1" : "0");
      formData.set("saveMentor", flags.saveMentor ? "1" : "0");
      const next = await saveStudentFacultyMentoringAction(formData);
      setResult(next);
      if (next.ok) {
        toast.success(next.message);
        onHouseSaved(next.context);
      } else if (next.context) {
        toast.error(academicFeedbackMessage(next.message, "Unable to save mentoring changes."));
        onHouseSaved(next.context);
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to save mentoring changes."));
      }
    });
  }

  function requestSave() {
    if (!canSave) return;
    const needsClassTeacherConfirm = classTeacherChanged;
    const needsMentorConfirm = mentorChanged;
    if (needsClassTeacherConfirm || needsMentorConfirm) {
      setConfirm({
        kind: "bundle",
        saveClassTeacher: classTeacherChanged,
        saveHouse: houseChanged,
        saveMentor: mentorChanged,
      });
      return;
    }
    runSave({
      saveClassTeacher: classTeacherChanged,
      saveHouse: houseChanged,
      saveMentor: mentorChanged,
    });
  }

  const sectionImpact = preview
    ? `Class Teacher is a section-level assignment for ${preview.sectionName ?? "this section"}. About ${preview.sectionStudentCount} active student(s) in the section will see the updated Class Teacher. Assignment history is preserved.`
    : "Class Teacher is a section-level assignment. Every eligible student in the section is affected. Assignment history is preserved.";
  const mentorImpact = selectedHouse
    ? `Mentor is a house-level assignment for ${selectedHouse.label}. About ${selectedHouse.studentCount} active student(s) in that house will see the updated Mentor. This student's house allocation is separate and individual. Assignment history is preserved.`
    : "Mentor is a house-level assignment. Changing Mentor affects every student allocated to that house.";

  return (
    <section
      id="faculty-mentoring-information"
      aria-labelledby="faculty-mentoring-heading"
      className="space-y-2.5 border-t border-[var(--issm-line)] pt-3 scroll-mt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          id="faculty-mentoring-heading"
          className="text-[13px] font-semibold text-[var(--issm-ink)]"
        >
          Class Teacher &amp; Mentor Allotment
        </p>
        <span className="text-[11px] text-[var(--issm-muted)]">
          Class Teacher: section-level · House: individual · Mentor: house-level
        </span>
      </div>

      {!mappingOk || !sectionId || !programmeId || !batchId || !semesterId ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          Select Programme, Academic Year, Semester, and Section above before choosing Class Teacher
          and Mentor.
        </p>
      ) : previewPending ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          <IssmPendingLabel pending label="Loading faculty and mentoring options…" />
        </p>
      ) : previewError ? (
        <p className="text-[12px] text-destructive">{previewError}</p>
      ) : (
        <div className="space-y-2.5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field name="classTeacherUserId" label="Class Teacher Allotment">
              <select
                id="classTeacherUserId"
                name="classTeacherUserId"
                disabled={!studentIsActive || pending || filteredFaculty.length === 0}
                value={classTeacherUserId}
                onChange={(event) => setClassTeacherUserId(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {filteredFaculty.length === 0 ? "No eligible faculty" : "Select class teacher…"}
                </option>
                {filteredFaculty.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.fullName}
                    {person.employeeId ? ` · ${person.employeeId}` : ""}
                  </option>
                ))}
              </select>
              {preview?.classTeacherInaccessible ? (
                <p className="mt-1 text-[11px] text-destructive" role="status">
                  Saving a new Class Teacher requires a verified TEST scope for the existing ACTIVE assignment.
                </p>
              ) : null}
            </Field>

            <Field name="houseId" label="House">
              <select
                id="houseId"
                name="houseId"
                disabled={!studentIsActive || pending || filteredHouses.length === 0}
                value={houseId}
                onChange={(event) => setHouseId(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {filteredHouses.length === 0
                    ? "No active houses on this campus"
                    : "Select house…"}
                </option>
                {filteredHouses.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                    {option.mentorName ? ` · ${option.mentorName}` : ""}
                  </option>
                ))}
              </select>
            </Field>

            <Field name="mentorUserId" label="Mentor Allotment">
              <select
                id="mentorUserId"
                name="mentorUserId"
                disabled={!studentIsActive || pending || !houseId || filteredMentors.length === 0}
                value={mentorUserId}
                onChange={(event) => setMentorUserId(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">
                  {!houseId
                    ? "Select a house first…"
                    : filteredMentors.length === 0
                      ? "No eligible faculty"
                      : "Select house mentor…"}
                </option>
                {filteredMentors.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.fullName}
                    {person.employeeId ? ` · ${person.employeeId}` : ""}
                  </option>
                ))}
              </select>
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

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="compact"
              disabled={!canSave}
              onClick={requestSave}
            >
              {pending ? "Saving…" : "Save mentoring changes"}
            </Button>
          </div>

          <div className="border-t border-[var(--issm-line)] pt-3">
            <button
              type="button"
              className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
              onClick={() => setAdvancedOpen((open) => !open)}
            >
              {advancedOpen ? "Hide" : "Show"} Advanced Faculty Allocation (subject faculty)
            </button>
            {advancedOpen ? (
              <div className="mt-3">
                <SectionFacultyAllocationFields
                  sectionId={sectionId}
                  programmeId={programmeId}
                  batchId={batchId}
                  semesterId={semesterId}
                  disabled={!studentIsActive}
                />
              </div>
            ) : null}
          </div>
        </div>
      )}

      {confirm?.kind === "bundle" ? (
        <AcademicConfirmDialog
          title="Confirm faculty and mentoring changes?"
          message={[
            confirm.saveClassTeacher ? sectionImpact : null,
            confirm.saveHouse
              ? `House allocation will be updated for ${context.student.full_name} only.`
              : null,
            confirm.saveMentor ? mentorImpact : null,
          ]
            .filter(Boolean)
            .join("\n\n")}
          confirmLabel="Save mentoring changes"
          pending={pending}
          onClose={() => {
            if (!pending) setConfirm(null);
          }}
          onConfirm={() => {
            const flags = confirm;
            setConfirm(null);
            runSave({
              saveClassTeacher: flags.saveClassTeacher,
              saveHouse: flags.saveHouse,
              saveMentor: flags.saveMentor,
            });
          }}
        />
      ) : null}
    </section>
  );
}
