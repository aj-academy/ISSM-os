"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { EndAssignmentButton } from "@/components/academic-mapping/end-assignment-button";
import { Button } from "@/components/ui/button";
import {
  subjectsForSchedulingClass,
  type AcademicSchedulingContext,
} from "@/lib/academic-scheduling";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
import { createAssignmentAction, endAssignmentAction } from "@/server/actions/academic-mapping";

type SubjectOption = { id: string; label: string; programmeId?: string; semesterId?: string | null };
type FacultyOption = { id: string; label: string };

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function SubjectAllocationGrid({
  context,
  subjects,
  faculty,
  assignments,
}: {
  context: AcademicSchedulingContext;
  subjects: SubjectOption[];
  faculty: FacultyOption[];
  assignments: TeachingAssignmentRow[];
}) {
  const classSubjects = subjectsForSchedulingClass(subjects, context);
  const active = assignments.filter(
    (row) =>
      row.assignmentType === "SUBJECT" &&
      row.status === "ACTIVE" &&
      row.subjectId &&
      (!row.sectionId || row.sectionId === context.sectionId),
  );

  return (
    <div className="min-w-0 space-y-2" data-subject-allocation-grid>
      {faculty.length === 0 ? (
        <p className="text-[13px] text-muted-foreground" role="status">
          No faculty are available for this campus.
        </p>
      ) : null}
      {classSubjects.length === 0 ? (
        <p className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-[13px] text-muted-foreground" role="status">
          No subjects for this class. Add them in Academic Setup.
        </p>
      ) : (
        <div className="overflow-x-auto overflow-y-clip rounded-md border border-[var(--issm-line)] bg-white">
          <div className="hidden border-b border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2 text-[12px] font-semibold text-muted-foreground md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_6.5rem] md:gap-3">
            <span>Subject</span>
            <span>Assigned faculty</span>
            <span>Select faculty</span>
            <span>Status</span>
          </div>
          <ul>
            {classSubjects.map((subject) => (
              <SubjectAllocationRow
                key={`${subject.id}:${active
                  .filter((row) => row.subjectId === subject.id)
                  .map((row) => row.recordId)
                  .join(",")}`}
                subject={subject}
                faculty={faculty}
                context={context}
                active={active.filter((row) => row.subjectId === subject.id)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SubjectAllocationRow({
  subject,
  faculty,
  context,
  active,
}: {
  subject: SubjectOption;
  faculty: FacultyOption[];
  context: AcademicSchedulingContext;
  active: TeachingAssignmentRow[];
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const soleFacultyId = active.length === 1 ? (active[0]?.facultyProfileId ?? "") : "";
  const [facultyId, setFacultyId] = useState(soleFacultyId);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const selectId = `faculty-${subject.id}`;
  const unchanged = active.length === 1 && facultyId !== "" && facultyId === soleFacultyId;
  const status = active.length === 0 ? "Unassigned" : active.length === 1 ? "Assigned" : "Multiple";

  function save() {
    if (!facultyId) {
      setError("Select faculty.");
      return;
    }
    if (unchanged) return;
    const replacing = active.some((row) => row.facultyProfileId !== facultyId);
    if (replacing) {
      setConfirmOpen(true);
      return;
    }
    startTransition(async () => {
      await persist(facultyId);
    });
  }

  async function persist(nextFacultyId: string) {
    setError(null);
    const today = todayIso();
    const keep = active.find((row) => row.facultyProfileId === nextFacultyId);
    const toEnd = active.filter((row) => row.facultyProfileId !== nextFacultyId);

    if (!keep) {
      const payload = new FormData();
      payload.set("facultyProfileId", nextFacultyId);
      payload.set("subjectId", subject.id);
      payload.set("programmeId", context.programmeId);
      payload.set("batchId", context.batchId);
      payload.set("semesterId", context.semesterId);
      payload.set("sectionId", context.sectionId);
      payload.set("effectiveFrom", today);
      const created = await createAssignmentAction(payload);
      if (!created.ok) {
        const message = academicFeedbackMessage(created.message, "Unable to save subject faculty.");
        setError(message);
        toast.error(message);
        return;
      }
    }

    for (const row of toEnd) {
      const end = new FormData();
      end.set("id", row.recordId);
      end.set("effectiveTo", today);
      const ended = await endAssignmentAction(end);
      if (!ended.ok) {
        const message = academicFeedbackMessage(
          ended.message,
          "The previous assignment could not be ended.",
        );
        setError(message);
        toast.error(message);
        router.refresh();
        return;
      }
    }

    toast.success("Subject faculty saved.");
    setConfirmOpen(false);
    router.refresh();
  }

  const nextLabel = faculty.find((row) => row.id === facultyId)?.label ?? "the selected faculty";
  const endingLabel = active
    .filter((row) => row.facultyProfileId !== facultyId)
    .map((row) => row.facultyName)
    .join(", ");
  const keeping = active.some((row) => row.facultyProfileId === facultyId);

  return (
    <li className="border-b border-[var(--issm-line)] px-3 py-3 last:border-b-0 md:py-2">
      <div className="grid gap-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_6.5rem] md:items-center md:gap-3">
        <p className="text-[13px] font-medium text-[var(--issm-ink)]">{subject.label}</p>
        <div className="min-w-0 text-[13px]">
          <p className="mb-1 text-[12px] text-muted-foreground md:hidden">Assigned faculty</p>
          {active.length === 0 ? (
            <span className="text-muted-foreground">Unassigned</span>
          ) : (
            <ul className="space-y-1">
              {active.map((row) => (
                <li key={row.recordId} className="flex items-center gap-1">
                  <span className="min-w-0 truncate font-medium text-[var(--issm-navy)]">
                    {row.facultyName}
                  </span>
                  <EndAssignmentButton id={row.recordId} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor={selectId}>
            Faculty for {subject.label}
          </label>
          <select
            id={selectId}
            value={facultyId}
            disabled={pending || faculty.length === 0}
            onChange={(event) => {
              setFacultyId(event.target.value);
              setError(null);
            }}
            className="h-[34px] min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-[13px] disabled:opacity-60"
          >
            <option value="">Select faculty</option>
            {faculty.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
          <Button type="button" size="compact" disabled={pending || !facultyId || unchanged} onClick={save}>
            {pending ? "Saving…" : unchanged ? "Saved" : "Save"}
          </Button>
        </div>
        <p
          className={`text-[12px] font-semibold ${
            status === "Unassigned" ? "text-[var(--issm-danger)]" : "text-[var(--issm-ink)]"
          }`}
          aria-live="polite"
        >
          <span className="font-medium text-muted-foreground md:hidden">Status </span>
          {pending ? "Saving" : status}
        </p>
      </div>
      {error ? (
        <p className="mt-2 text-[12px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {confirmOpen ? (
        <AcademicConfirmDialog
          title="Change subject faculty"
          message={
            keeping
              ? `End ${endingLabel} for ${subject.label}. ${nextLabel} stays assigned. History is kept.`
              : `End ${endingLabel} for ${subject.label} and assign ${nextLabel}. The ended row stays in history.`
          }
          confirmLabel="Save faculty"
          pending={pending}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => {
            startTransition(async () => {
              await persist(facultyId);
            });
          }}
        />
      ) : null}
    </li>
  );
}
