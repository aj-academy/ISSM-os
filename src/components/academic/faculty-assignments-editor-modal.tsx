"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Field } from "@/components/academic/fields";
import { AdmissionsStatusBadge } from "@/components/admissions/ui";
import { Button } from "@/components/ui/button";
import { formatDisplayDate, toDateInputValue } from "@/lib/datetime/display-format";
import { todayCivilDate } from "@/lib/timetable/day-of-week";
import { cn } from "@/lib/utils";
import {
  assignAcademicHouseMentorAction,
  assignSectionClassTeacherAction,
  closeAcademicHouseMentorAction,
  closeSectionClassTeacherAction,
  createAssignmentAction,
  endAssignmentAction,
  loadFacultyAssignmentsEditorAction,
  reactivateAssignmentAction,
  updateAssignmentAction,
} from "@/server/actions/academic-mapping";
import type {
  FacultyAssignmentsEditorContext,
  FacultyEditorSubjectAssignment,
} from "@/server/services/academic-mapping/faculty-assignments-editor";

type TabKey = "subject" | "class-teacher" | "mentorship";

type ConfirmClose = {
  kind: "subject" | "class-teacher" | "mentorship";
  id: string;
  label: string;
  /** Earliest allowed end date (YYYY-MM-DD); assignments cannot end before they start. */
  minDate: string;
} | null;

type ConfirmReactivate = { id: string; label: string; effectiveFrom: string } | null;

type ConfirmReplace = {
  kind: "class-teacher" | "mentorship";
  slotLabel: string;
  currentName: string;
} | null;

function sectionOptionLabel(context: FacultyAssignmentsEditorContext, sectionId: string): string {
  const section = context.options.sections.find((s) => s.id === sectionId);
  if (!section) return "this section";
  const batch = context.options.batches.find((b) => b.id === section.batchId);
  const prog = batch
    ? context.options.programmes.find((p) => p.id === batch.programmeId)
    : undefined;
  const sem = context.options.semesters.find((sm) => sm.id === section.semesterId);
  return [prog?.label, batch?.label, sem?.label, section.label].filter(Boolean).join(" · ");
}

function holderSuffix(
  holder: { userId: string; name: string } | null,
  facultyUserId: string,
): string {
  if (!holder) return "";
  return holder.userId === facultyUserId ? " (already assigned)" : ` (current: ${holder.name})`;
}

export function FacultyAssignmentsEditorModal({
  facultyId,
  initialName,
  onClose,
}: {
  facultyId: string;
  initialName?: string;
  onClose: () => void;
}) {
  const toast = useAcademicToast();
  const [tab, setTab] = useState<TabKey>("subject");
  const [context, setContext] = useState<FacultyAssignmentsEditorContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const todayIso = todayCivilDate();

  // Add Subject Teaching Assignment form state
  const [addingSubject, setAddingSubject] = useState(false);
  const [programmeId, setProgrammeId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [specializationId, setSpecializationId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso);
  const [effectiveTo, setEffectiveTo] = useState("");
  const [reason, setReason] = useState("");

  // Edit Subject Assignment dates state
  const [editingSubject, setEditingSubject] = useState<FacultyEditorSubjectAssignment | null>(null);
  const [editFrom, setEditFrom] = useState("");
  const [editTo, setEditTo] = useState("");
  const [editReason, setEditReason] = useState("");

  // Assign Class Teacher state
  const [ctSectionId, setCtSectionId] = useState("");
  const [ctReason, setCtReason] = useState("");

  // Assign Mentor state
  const [mentorHouseId, setMentorHouseId] = useState("");
  const [mentorReason, setMentorReason] = useState("");

  // Close / End confirmation dialog state
  const [confirmClose, setConfirmClose] = useState<ConfirmClose>(null);
  const [closeDate, setCloseDate] = useState(todayIso);
  const [closeReason, setCloseReason] = useState("");
  const [confirmReactivate, setConfirmReactivate] = useState<ConfirmReactivate>(null);
  const [confirmReplace, setConfirmReplace] = useState<ConfirmReplace>(null);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await loadFacultyAssignmentsEditorAction(facultyId);
    if (res.ok) {
      setContext(res.data);
    } else {
      setError(res.message);
    }
    setLoading(false);
  }, [facultyId]);

  useEffect(() => {
    let active = true;
    void loadFacultyAssignmentsEditorAction(facultyId).then((res) => {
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
  }, [facultyId]);

  const filteredBatches = useMemo(() => {
    if (!context) return [];
    return context.options.batches.filter((b) => {
      if (programmeId && b.programmeId !== programmeId) return false;
      if (academicYearId && b.academicYearId !== academicYearId) return false;
      return true;
    });
  }, [context, programmeId, academicYearId]);

  const filteredSemesters = useMemo(() => {
    if (!context) return [];
    return context.options.semesters.filter((s) => !programmeId || s.programmeId === programmeId);
  }, [context, programmeId]);

  const filteredSections = useMemo(() => {
    if (!context) return [];
    return context.options.sections.filter((s) => {
      if (batchId && s.batchId !== batchId) return false;
      if (semesterId && s.semesterId !== semesterId) return false;
      return true;
    });
  }, [context, batchId, semesterId]);

  const filteredSubjects = useMemo(() => {
    if (!context) return [];
    return context.options.subjects.filter((s) => {
      if (programmeId && s.programmeId !== programmeId) return false;
      if (semesterId && s.semesterId && s.semesterId !== semesterId) return false;
      return true;
    });
  }, [context, programmeId, semesterId]);

  const filteredSpecializations = useMemo(() => {
    if (!context) return [];
    return context.options.specializations.filter(
      (s) => !programmeId || s.programmeId === programmeId,
    );
  }, [context, programmeId]);

  const activeSubjectCount =
    context?.subjectAssignments.filter((a) => a.status === "ACTIVE").length ?? 0;
  const activeCtCount =
    context?.classTeacherAssignments.filter((a) => a.status === "ACTIVE").length ?? 0;
  const activeMentorCount =
    context?.mentorAssignments.filter((a) => a.status === "ACTIVE").length ?? 0;

  function resetSubjectForm() {
    setProgrammeId("");
    setAcademicYearId("");
    setBatchId("");
    setSemesterId("");
    setSectionId("");
    setSubjectId("");
    setSpecializationId("");
    setEffectiveFrom(todayIso);
    setEffectiveTo("");
    setReason("");
  }

  function submitAddSubject() {
    if (!context) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("facultyProfileId", context.faculty.id);
      fd.set("programmeId", programmeId);
      fd.set("batchId", batchId);
      fd.set("semesterId", semesterId);
      fd.set("sectionId", sectionId);
      fd.set("subjectId", subjectId);
      if (specializationId) fd.set("specializationId", specializationId);
      fd.set("effectiveFrom", effectiveFrom);
      if (effectiveTo) fd.set("effectiveTo", effectiveTo);
      if (reason.trim()) fd.set("changeReason", reason.trim());
      const res = await createAssignmentAction(fd);
      if (res.ok) {
        toast.success("Teaching assignment added.");
        setAddingSubject(false);
        resetSubjectForm();
        await loadContext();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to add teaching assignment."));
      }
    });
  }

  function submitEditSubject() {
    if (!editingSubject) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", editingSubject.id);
      fd.set("effectiveFrom", editFrom);
      if (editTo) fd.set("effectiveTo", editTo);
      if (editReason.trim()) fd.set("changeReason", editReason.trim());
      const res = await updateAssignmentAction(fd);
      if (res.ok) {
        toast.success("Assignment updated.");
        setEditingSubject(null);
        await loadContext();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to update assignment."));
      }
    });
  }

  function submitReactivateSubject() {
    if (!confirmReactivate) return;
    const target = confirmReactivate;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", target.id);
      // Omitting effectiveFrom keeps the original start date on the server.
      const res = await reactivateAssignmentAction(fd);
      if (res.ok) {
        toast.success("Teaching assignment reactivated.");
        setConfirmReactivate(null);
        await loadContext();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to reactivate assignment."));
      }
    });
  }

  function requestAssignClassTeacher() {
    if (!context || !ctSectionId) return;
    const section = context.options.sections.find((s) => s.id === ctSectionId);
    const holder = section?.currentClassTeacher;
    if (holder && holder.userId !== context.faculty.userId) {
      setConfirmReplace({
        kind: "class-teacher",
        slotLabel: sectionOptionLabel(context, ctSectionId),
        currentName: holder.name,
      });
      return;
    }
    submitAssignClassTeacher();
  }

  function requestAssignMentor() {
    if (!context || !mentorHouseId) return;
    const house = context.options.houses.find((h) => h.id === mentorHouseId);
    const holder = house?.currentMentor;
    if (holder && holder.userId !== context.faculty.userId) {
      setConfirmReplace({
        kind: "mentorship",
        slotLabel: house?.label ?? "this house",
        currentName: holder.name,
      });
      return;
    }
    submitAssignMentor();
  }

  function submitAssignClassTeacher() {
    if (!context || !ctSectionId) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("sectionId", ctSectionId);
      fd.set("facultyUserId", context.faculty.userId);
      fd.set("campusId", context.campus.id);
      if (ctReason.trim()) fd.set("reason", ctReason.trim());
      const res = await assignSectionClassTeacherAction(fd);
      if (res.ok) {
        toast.success("Class teacher assignment saved.");
        setConfirmReplace(null);
        setCtSectionId("");
        setCtReason("");
        await loadContext();
      } else {
        toast.error(
          academicFeedbackMessage(res.message, "Unable to assign class teacher."),
        );
      }
    });
  }

  function submitAssignMentor() {
    if (!context || !mentorHouseId) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("houseId", mentorHouseId);
      fd.set("facultyUserId", context.faculty.userId);
      fd.set("campusId", context.campus.id);
      if (mentorReason.trim()) fd.set("reason", mentorReason.trim());
      const res = await assignAcademicHouseMentorAction(fd);
      if (res.ok) {
        toast.success("Mentorship assignment saved.");
        setConfirmReplace(null);
        setMentorHouseId("");
        setMentorReason("");
        await loadContext();
      } else {
        toast.error(
          academicFeedbackMessage(res.message, "Unable to assign mentorship."),
        );
      }
    });
  }

  function executeConfirmClose() {
    if (!confirmClose || !context) return;
    const target = confirmClose;
    if (closeDate && closeDate < target.minDate) {
      toast.error(
        `The end date cannot be before the assignment start date (${formatDisplayDate(target.minDate)}).`,
      );
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      if (target.kind === "subject") {
        fd.set("id", target.id);
        fd.set("effectiveTo", closeDate || todayIso);
        if (closeReason.trim()) fd.set("changeReason", closeReason.trim());
      } else {
        fd.set("assignmentId", target.id);
        fd.set("campusId", context.campus.id);
        fd.set("effectiveTo", closeDate || todayIso);
        if (closeReason.trim()) fd.set("reason", closeReason.trim());
      }
      const res =
        target.kind === "subject"
          ? await endAssignmentAction(fd)
          : target.kind === "class-teacher"
            ? await closeSectionClassTeacherAction(fd)
            : await closeAcademicHouseMentorAction(fd);
      if (res.ok) {
        toast.success(
          target.kind === "subject"
            ? "Teaching assignment ended. Faculty profile remains active."
            : target.kind === "class-teacher"
              ? "Class teacher assignment closed. Faculty profile remains active."
              : "Mentorship assignment ended. Faculty profile remains active.",
        );
        setConfirmClose(null);
        setCloseReason("");
        await loadContext();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to close assignment."));
      }
    });
  }

  return (
    <>
      <AcademicDialog
        title={
          context
            ? `Edit assignments: ${context.faculty.fullName}`
            : `Edit assignments${initialName ? `: ${initialName}` : ""}`
        }
        subtitle={
          context
            ? `${context.faculty.employeeId} · ${context.campus.name} · Profile status: ${context.faculty.status === "ACTIVE" ? "Active" : "Inactive"}`
            : undefined
        }
        size="workspace"
        onClose={onClose}
        loading={loading}
        error={error}
        onRetry={loadContext}
        footer={
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Close
          </Button>
        }
      >
        {context ? (
          <div className="space-y-4">
            <div className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[12px] text-emerald-950">
              <strong>Faculty profile stays independent:</strong> Ending or closing any assignment
              below preserves the faculty profile, login account, all other active assignments, and
              all historical attendance, assessment, and marks records.
            </div>

            <div
              role="tablist"
              aria-label="Faculty assignment responsibilities"
              className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-2"
            >
              {(
                [
                  { id: "subject", label: `Subject Teaching (${activeSubjectCount} active)` },
                  { id: "class-teacher", label: `Class Teacher (${activeCtCount} active)` },
                  { id: "mentorship", label: `Mentorship (${activeMentorCount} active)` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "cursor-pointer rounded-md border px-3 py-1.5 text-[13px] font-semibold transition-colors",
                    tab === item.id
                      ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-navy)]"
                      : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === "subject" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] text-[var(--issm-muted)]">
                    Programme, academic year, batch, semester, section, subject, and optional
                    specialization assignments on {context.campus.name}.
                  </p>
                  <Button
                    type="button"
                    size="compact"
                    disabled={pending || context.faculty.status !== "ACTIVE"}
                    onClick={() => {
                      setEditingSubject(null);
                      setAddingSubject((prev) => !prev);
                    }}
                  >
                    {addingSubject ? "Cancel New Assignment" : "Add Subject Assignment"}
                  </Button>
                </div>

                {addingSubject ? (
                  <div className="space-y-3 rounded-md border border-[var(--issm-brand)]/40 bg-white p-3">
                    <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                      Add Subject Teaching Assignment
                    </p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field name="prog" label="Programme">
                        <select
                          id="prog"
                          value={programmeId}
                          onChange={(e) => {
                            setProgrammeId(e.target.value);
                            setBatchId("");
                            setSemesterId("");
                            setSectionId("");
                            setSubjectId("");
                            setSpecializationId("");
                          }}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">Select programme…</option>
                          {context.options.programmes.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="ay" label="Academic Year">
                        <select
                          id="ay"
                          value={academicYearId}
                          onChange={(e) => {
                            setAcademicYearId(e.target.value);
                            setBatchId("");
                            setSectionId("");
                          }}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">All academic years</option>
                          {context.options.academicYears.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="batch" label="Batch">
                        <select
                          id="batch"
                          value={batchId}
                          onChange={(e) => {
                            setBatchId(e.target.value);
                            setSectionId("");
                          }}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">Select batch…</option>
                          {filteredBatches.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="sem" label="Semester">
                        <select
                          id="sem"
                          value={semesterId}
                          onChange={(e) => {
                            setSemesterId(e.target.value);
                            setSectionId("");
                            setSubjectId("");
                          }}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">Select semester…</option>
                          {filteredSemesters.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="sec" label="Section">
                        <select
                          id="sec"
                          value={sectionId}
                          onChange={(e) => setSectionId(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">Select section…</option>
                          {filteredSections.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="sub" label="Subject">
                        <select
                          id="sub"
                          value={subjectId}
                          onChange={(e) => setSubjectId(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">Select subject…</option>
                          {filteredSubjects.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="spec" label="Specialization (optional)">
                        <select
                          id="spec"
                          value={specializationId}
                          onChange={(e) => setSpecializationId(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        >
                          <option value="">None / General</option>
                          {filteredSpecializations.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="effFrom" label="Effective From">
                        <input
                          id="effFrom"
                          type="date"
                          value={effectiveFrom}
                          onChange={(e) => setEffectiveFrom(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        />
                      </Field>
                      <Field name="effTo" label="Effective To (optional)">
                        <input
                          id="effTo"
                          type="date"
                          value={effectiveTo}
                          onChange={(e) => setEffectiveTo(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        />
                      </Field>
                    </div>
                    <Field name="assignReason" label="Reason / Note (optional)">
                      <input
                        id="assignReason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. Semester workload allocation"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                      />
                    </Field>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="compact"
                        disabled={
                          pending ||
                          !programmeId ||
                          !batchId ||
                          !semesterId ||
                          !sectionId ||
                          !subjectId ||
                          !effectiveFrom
                        }
                        onClick={submitAddSubject}
                      >
                        {pending ? "Saving…" : "Save Assignment"}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {editingSubject ? (
                  <div className="space-y-3 rounded-md border border-[var(--issm-info)]/40 bg-white p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                        Edit dates: {editingSubject.subjectName} ({editingSubject.sectionName})
                      </p>
                      <Button
                        type="button"
                        size="row"
                        variant="ghost"
                        onClick={() => setEditingSubject(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field name="editFrom" label="Effective From">
                        <input
                          id="editFrom"
                          type="date"
                          value={editFrom}
                          onChange={(e) => setEditFrom(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        />
                      </Field>
                      <Field name="editTo" label="Effective To (optional)">
                        <input
                          id="editTo"
                          type="date"
                          value={editTo}
                          onChange={(e) => setEditTo(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        />
                      </Field>
                      <Field name="editReason" label="Reason / Note (optional)">
                        <input
                          id="editReason"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                        />
                      </Field>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="compact"
                        disabled={pending || !editFrom}
                        onClick={submitEditSubject}
                      >
                        {pending ? "Updating…" : "Update Assignment"}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {context.subjectAssignments.length === 0 ? (
                  <p className="rounded-md border border-dashed border-[var(--issm-line)] p-4 text-[13px] text-[var(--issm-muted)]">
                    No subject teaching assignments recorded for this faculty member on{" "}
                    {context.campus.name}.
                  </p>
                ) : (
                  <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                    <table className="academic-table min-w-[820px]">
                      <thead>
                        <tr>
                          <th>Programme · Year · Batch</th>
                          <th>Semester · Section</th>
                          <th>Subject · Specialization</th>
                          <th>Effective Dates</th>
                          <th>Status</th>
                          <th className="academic-col-actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {context.subjectAssignments.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <div className="font-medium text-[var(--issm-ink)]">{row.programmeName}</div>
                              <div className="text-[11px] text-[var(--issm-muted)]">
                                {row.academicYearName} · {row.batchName}
                              </div>
                            </td>
                            <td>
                              <div>{row.semesterName}</div>
                              <div className="text-[11px] text-[var(--issm-muted)]">{row.sectionName}</div>
                            </td>
                            <td>
                              <div className="font-medium text-[var(--issm-ink)]">{row.subjectName}</div>
                              {row.specializationName ? (
                                <div className="text-[11px] text-[var(--issm-muted)]">
                                  Specialization: {row.specializationName}
                                </div>
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap text-[12px]">
                              {formatDisplayDate(row.effectiveFrom)} →{" "}
                              {row.effectiveTo ? formatDisplayDate(row.effectiveTo) : "Ongoing"}
                              {row.changeReason ? (
                                <div className="text-[11px] text-[var(--issm-muted)]">{row.changeReason}</div>
                              ) : null}
                            </td>
                            <td>
                              <AdmissionsStatusBadge
                                label={row.status === "ACTIVE" ? "Active" : "Ended"}
                                tone={row.status === "ACTIVE" ? "success" : "neutral"}
                              />
                            </td>
                            <td className="academic-col-actions whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                {row.status === "ACTIVE" ? (
                                  <>
                                    <Button
                                      type="button"
                                      size="row"
                                      variant="outline"
                                      disabled={pending}
                                      onClick={() => {
                                        setAddingSubject(false);
                                        setEditingSubject(row);
                                        setEditFrom(row.effectiveFrom.slice(0, 10));
                                        setEditTo(row.effectiveTo ? row.effectiveTo.slice(0, 10) : "");
                                        setEditReason(row.changeReason ?? "");
                                      }}
                                    >
                                      Edit Dates
                                    </Button>
                                    <Button
                                      type="button"
                                      size="row"
                                      variant="outline"
                                      disabled={pending}
                                      className="border-amber-300 text-amber-800 hover:bg-amber-50"
                                      onClick={() => {
                                        setCloseDate(todayIso);
                                        setCloseReason("");
                                        setConfirmClose({
                                          kind: "subject",
                                          id: row.id,
                                          label: `${row.subjectName} (${row.sectionName})`,
                                          minDate: toDateInputValue(row.effectiveFrom),
                                        });
                                      }}
                                    >
                                      End Assignment
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    type="button"
                                    size="row"
                                    variant="outline"
                                    disabled={pending}
                                    onClick={() =>
                                      setConfirmReactivate({
                                        id: row.id,
                                        label: `${row.subjectName} (${row.sectionName})`,
                                        effectiveFrom: row.effectiveFrom,
                                      })
                                    }
                                  >
                                    Reactivate
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}

            {tab === "class-teacher" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-3">
                  <div className="min-w-[220px] flex-1">
                    <label htmlFor="ct-section" className="mb-1 block text-[12px] font-medium text-[var(--issm-ink)]">
                      Assign as Class Teacher for Section
                    </label>
                    <select
                      id="ct-section"
                      value={ctSectionId}
                      onChange={(e) => setCtSectionId(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                    >
                      <option value="">Select section…</option>
                      {context.options.sections.map((s) => (
                        <option
                          key={s.id}
                          value={s.id}
                          disabled={s.currentClassTeacher?.userId === context.faculty.userId}
                        >
                          {sectionOptionLabel(context, s.id)}
                          {holderSuffix(s.currentClassTeacher, context.faculty.userId)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-[200px] flex-1">
                    <label htmlFor="ct-reason" className="mb-1 block text-[12px] font-medium text-[var(--issm-ink)]">
                      Reason (optional)
                    </label>
                    <input
                      id="ct-reason"
                      value={ctReason}
                      onChange={(e) => setCtReason(e.target.value)}
                      placeholder="e.g. Term handover"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                    />
                  </div>
                  <Button
                    type="button"
                    size="compact"
                    disabled={pending || !ctSectionId || context.faculty.status !== "ACTIVE"}
                    onClick={requestAssignClassTeacher}
                  >
                    Assign Class Teacher
                  </Button>
                </div>

                {context.classTeacherAssignments.length === 0 ? (
                  <p className="rounded-md border border-dashed border-[var(--issm-line)] p-4 text-[13px] text-[var(--issm-muted)]">
                    No class teacher responsibilities recorded on {context.campus.name}.
                  </p>
                ) : (
                  <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                    <table className="academic-table min-w-[700px]">
                      <thead>
                        <tr>
                          <th>Programme · Year · Batch</th>
                          <th>Semester · Section</th>
                          <th>Effective Dates</th>
                          <th>Status</th>
                          <th className="academic-col-actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {context.classTeacherAssignments.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <div className="font-medium text-[var(--issm-ink)]">{row.programmeName}</div>
                              <div className="text-[11px] text-[var(--issm-muted)]">
                                {row.academicYearName} · {row.batchName}
                              </div>
                            </td>
                            <td>
                              <div>{row.semesterName}</div>
                              <div className="text-[11px] text-[var(--issm-muted)]">{row.sectionName}</div>
                            </td>
                            <td className="whitespace-nowrap text-[12px]">
                              {formatDisplayDate(row.effectiveFrom)} →{" "}
                              {row.effectiveTo ? formatDisplayDate(row.effectiveTo) : "Ongoing"}
                            </td>
                            <td>
                              <AdmissionsStatusBadge
                                label={row.status === "ACTIVE" ? "Active" : "Closed"}
                                tone={row.status === "ACTIVE" ? "success" : "neutral"}
                              />
                            </td>
                            <td className="academic-col-actions whitespace-nowrap">
                              {row.status === "ACTIVE" ? (
                                <Button
                                  type="button"
                                  size="row"
                                  variant="outline"
                                  disabled={pending}
                                  className="border-amber-300 text-amber-800 hover:bg-amber-50"
                                  onClick={() => {
                                    setCloseDate(todayIso);
                                    setCloseReason("");
                                    setConfirmClose({
                                      kind: "class-teacher",
                                      id: row.id,
                                      label: `${row.programmeName} · ${row.semesterName} · ${row.sectionName}`,
                                      minDate: toDateInputValue(row.effectiveFrom),
                                    });
                                  }}
                                >
                                  Close Assignment
                                </Button>
                              ) : (
                                <span className="text-[12px] text-[var(--issm-muted)]">Closed</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}

            {tab === "mentorship" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-3">
                  <div className="min-w-[220px] flex-1">
                    <label htmlFor="mentor-house" className="mb-1 block text-[12px] font-medium text-[var(--issm-ink)]">
                      Assign as House Mentor
                    </label>
                    <select
                      id="mentor-house"
                      value={mentorHouseId}
                      onChange={(e) => setMentorHouseId(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                    >
                      <option value="">Select house…</option>
                      {context.options.houses.map((h) => (
                        <option
                          key={h.id}
                          value={h.id}
                          disabled={h.currentMentor?.userId === context.faculty.userId}
                        >
                          {h.code ? `${h.code} · ${h.label}` : h.label}
                          {holderSuffix(h.currentMentor, context.faculty.userId)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-[200px] flex-1">
                    <label htmlFor="mentor-reason" className="mb-1 block text-[12px] font-medium text-[var(--issm-ink)]">
                      Reason (optional)
                    </label>
                    <input
                      id="mentor-reason"
                      value={mentorReason}
                      onChange={(e) => setMentorReason(e.target.value)}
                      placeholder="e.g. Mentoring allocation"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
                    />
                  </div>
                  <Button
                    type="button"
                    size="compact"
                    disabled={pending || !mentorHouseId || context.faculty.status !== "ACTIVE"}
                    onClick={requestAssignMentor}
                  >
                    Assign Mentor
                  </Button>
                </div>

                {context.mentorAssignments.length === 0 ? (
                  <p className="rounded-md border border-dashed border-[var(--issm-line)] p-4 text-[13px] text-[var(--issm-muted)]">
                    No mentorship responsibilities recorded on {context.campus.name}.
                  </p>
                ) : (
                  <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                    <table className="academic-table min-w-[600px]">
                      <thead>
                        <tr>
                          <th>House</th>
                          <th>Effective Dates</th>
                          <th>Status</th>
                          <th className="academic-col-actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {context.mentorAssignments.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <div className="font-medium text-[var(--issm-ink)]">{row.houseName}</div>
                              {row.houseCode ? (
                                <div className="text-[11px] text-[var(--issm-muted)]">{row.houseCode}</div>
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap text-[12px]">
                              {formatDisplayDate(row.effectiveFrom)} →{" "}
                              {row.effectiveTo ? formatDisplayDate(row.effectiveTo) : "Ongoing"}
                            </td>
                            <td>
                              <AdmissionsStatusBadge
                                label={row.status === "ACTIVE" ? "Active" : "Ended"}
                                tone={row.status === "ACTIVE" ? "success" : "neutral"}
                              />
                            </td>
                            <td className="academic-col-actions whitespace-nowrap">
                              {row.status === "ACTIVE" ? (
                                <Button
                                  type="button"
                                  size="row"
                                  variant="outline"
                                  disabled={pending}
                                  className="border-amber-300 text-amber-800 hover:bg-amber-50"
                                  onClick={() => {
                                    setCloseDate(todayIso);
                                    setCloseReason("");
                                    setConfirmClose({
                                      kind: "mentorship",
                                      id: row.id,
                                      label: row.houseName,
                                      minDate: toDateInputValue(row.effectiveFrom),
                                    });
                                  }}
                                >
                                  End Mentorship
                                </Button>
                              ) : (
                                <span className="text-[12px] text-[var(--issm-muted)]">Ended</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </AcademicDialog>

      {confirmClose ? (
        <AcademicConfirmDialog
          title={
            confirmClose.kind === "subject"
              ? `End teaching assignment?`
              : confirmClose.kind === "class-teacher"
                ? `Close class teacher assignment?`
                : `End mentorship assignment?`
          }
          message={`This closes only "${confirmClose.label}". ${context?.faculty.fullName ?? "The faculty member"}'s profile, login account, other active assignments, and all historical records will remain intact.`}
          confirmLabel={
            confirmClose.kind === "subject"
              ? "End Assignment"
              : confirmClose.kind === "class-teacher"
                ? "Close Assignment"
                : "End Mentorship"
          }
          pending={pending}
          onClose={() => {
            if (!pending) setConfirmClose(null);
          }}
          onConfirm={executeConfirmClose}
        >
          <div className="mt-3 space-y-2.5">
            <Field name="closeDate" label="Effective End Date">
              <input
                id="closeDate"
                type="date"
                value={closeDate}
                min={confirmClose.minDate || undefined}
                onChange={(e) => setCloseDate(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
              />
            </Field>
            <Field name="closeReason" label="Reason (optional)">
              <input
                id="closeReason"
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value)}
                placeholder="e.g. Term completed / reassigned"
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]"
              />
            </Field>
          </div>
        </AcademicConfirmDialog>
      ) : null}

      {confirmReactivate ? (
        <AcademicConfirmDialog
          title="Reactivate teaching assignment?"
          message={`This reactivates "${confirmReactivate.label}" from its original start date (${formatDisplayDate(confirmReactivate.effectiveFrom)}) and clears its end date. Historical attendance, assessment, and marks records are unchanged.`}
          confirmLabel="Reactivate"
          pending={pending}
          onClose={() => {
            if (!pending) setConfirmReactivate(null);
          }}
          onConfirm={submitReactivateSubject}
        />
      ) : null}

      {confirmReplace ? (
        <AcademicConfirmDialog
          title={
            confirmReplace.kind === "class-teacher"
              ? "Replace current class teacher?"
              : "Replace current house mentor?"
          }
          message={`${confirmReplace.currentName} is currently the ${
            confirmReplace.kind === "class-teacher" ? "class teacher" : "mentor"
          } for "${confirmReplace.slotLabel}". Continuing closes that assignment and assigns ${
            context?.faculty.fullName ?? "this faculty member"
          } instead. ${confirmReplace.currentName}'s profile, login account, and other assignments stay active.`}
          confirmLabel={confirmReplace.kind === "class-teacher" ? "Replace Class Teacher" : "Replace Mentor"}
          pending={pending}
          onClose={() => {
            if (!pending) setConfirmReplace(null);
          }}
          onConfirm={
            confirmReplace.kind === "class-teacher" ? submitAssignClassTeacher : submitAssignMentor
          }
        />
      ) : null}
    </>
  );
}
