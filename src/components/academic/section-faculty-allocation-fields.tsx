"use client";

import { useEffect, useState, useTransition } from "react";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import {
  assignSectionClassTeacherAction,
  loadSectionFacultyAllocationAction,
  upsertSectionSubjectFacultyAction,
} from "@/server/actions/academic-mapping";
import type { SectionFacultyAllocationContext } from "@/types/section-faculty-allocation";

const SECTION_IMPACT_MESSAGE =
  "Subject Faculty and Class Teacher assignments apply to the whole section. Every eligible student in this section will see the updated faculty. Continue only if you intend a section-wide change.";

export function SectionFacultyAllocationFields({
  sectionId,
  programmeId,
  batchId,
  semesterId,
  disabled = false,
}: {
  sectionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  disabled?: boolean;
}) {
  const toast = useAcademicToast();
  const [context, setContext] = useState<SectionFacultyAllocationContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [saving, setSaving] = useState(false);
  const [classTeacherUserId, setClassTeacherUserId] = useState("");
  const [subjectChoices, setSubjectChoices] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<
    | { kind: "classTeacher" }
    | { kind: "subject"; subjectId: string; facultyProfileId: string; label: string }
    | null
  >(null);
  const busy = pending || saving;

  function reload() {
    if (!sectionId || !programmeId || !batchId || !semesterId) {
      setContext(null);
      return;
    }
    void loadSectionFacultyAllocationAction({
      sectionId,
      programmeId,
      batchId,
      semesterId,
    }).then((result) => {
      if (!result.ok) {
        setContext(null);
        setLoadError(result.message);
        return;
      }
      setLoadError(null);
      setContext(result.data);
      setClassTeacherUserId(result.data.classTeacher?.facultyUserId ?? "");
      const next: Record<string, string> = {};
      for (const row of result.data.subjects) {
        next[row.subjectId] = row.facultyProfileId ?? "";
      }
      setSubjectChoices(next);
    });
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) reload();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when placement keys change
  }, [sectionId, programmeId, batchId, semesterId]);

  if (!sectionId || !programmeId || !batchId || !semesterId) {
    return (
      <p className="text-[12px] text-[var(--issm-muted)]">
        Save programme cohort, semester, and section details before allocating faculty.
      </p>
    );
  }

  if (loadError) {
    return <p className="text-[12px] text-destructive">{loadError}</p>;
  }

  if (!context) {
    return <p className="text-[12px] text-[var(--issm-muted)]">Loading faculty allocation…</p>;
  }

  return (
    <div className="space-y-4 rounded-md border border-[var(--issm-line)] bg-[#f7f9fc] p-3 sm:col-span-2">
      <div>
        <p className="text-[13px] font-semibold text-[var(--issm-navy)]">Faculty allocation</p>
        <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
          Class Teacher and Subject Faculty are section-level. Changes affect all students enrolled in{" "}
          <strong>{context.sectionName}</strong>. Existing assignment history is preserved.
        </p>
      </div>

      <label className="block text-[12px] font-semibold text-[var(--issm-ink)]">
        Class Teacher
        <select
          className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
          value={classTeacherUserId}
          disabled={disabled || busy || context.classTeacherOptions.length === 0}
          onChange={(event) => setClassTeacherUserId(event.target.value)}
        >
          <option value="">Select class teacher…</option>
          {context.classTeacherOptions.map((person) => (
            <option key={person.userId} value={person.userId}>
              {person.fullName}
              {person.employeeId ? ` · ${person.employeeId}` : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="compact"
          disabled={
            disabled ||
            busy ||
            !classTeacherUserId ||
            classTeacherUserId === (context.classTeacher?.facultyUserId ?? "")
          }
          onClick={() => setConfirm({ kind: "classTeacher" })}
        >
          Save class teacher
        </Button>
        {context.classTeacher ? (
          <p className="self-center text-[11px] text-[var(--issm-muted)]">
            Current: {context.classTeacher.facultyName}
          </p>
        ) : null}
      </div>

      <div>
        <p className="text-[12px] font-semibold text-[var(--issm-ink)]">Subject Faculty Allocation</p>
        {context.subjects.length === 0 ? (
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            No active subjects for this programme and semester yet.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {context.subjects.map((row) => (
              <div
                key={row.subjectId}
                className="grid gap-2 rounded-md border border-[var(--issm-line)] bg-white p-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
              >
                <div>
                  <p className="text-[12px] font-medium text-[var(--issm-ink)]">
                    {row.code} — {row.name}
                  </p>
                  <p className="text-[11px] text-[var(--issm-muted)]">
                    {row.facultyName
                      ? `Current: ${row.facultyName}${row.facultyEmployeeId ? ` (${row.facultyEmployeeId})` : ""}`
                      : "Not assigned"}
                  </p>
                </div>
                <label className="block text-[11px] font-semibold text-[var(--issm-ink)]">
                  Faculty
                  <select
                    className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-60"
                    value={subjectChoices[row.subjectId] ?? ""}
                    disabled={disabled || busy || context.subjectFacultyOptions.length === 0}
                    onChange={(event) =>
                      setSubjectChoices((prev) => ({
                        ...prev,
                        [row.subjectId]: event.target.value,
                      }))
                    }
                  >
                    <option value="">Select faculty…</option>
                    {context.subjectFacultyOptions.map((person) => (
                      <option key={person.facultyProfileId} value={person.facultyProfileId}>
                        {person.fullName}
                        {person.employeeId ? ` · ${person.employeeId}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  size="compact"
                  disabled={
                    disabled ||
                    busy ||
                    !(subjectChoices[row.subjectId] ?? "") ||
                    (subjectChoices[row.subjectId] ?? "") === (row.facultyProfileId ?? "")
                  }
                  onClick={() => {
                    const facultyProfileId = subjectChoices[row.subjectId] ?? "";
                    if (!facultyProfileId) return;
                    const label =
                      context.subjectFacultyOptions.find((p) => p.facultyProfileId === facultyProfileId)
                        ?.fullName ?? "faculty";
                    setConfirm({
                      kind: "subject",
                      subjectId: row.subjectId,
                      facultyProfileId,
                      label: `${row.code} → ${label}`,
                    });
                  }}
                >
                  Save
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirm ? (
        <AcademicConfirmDialog
          title="Confirm section-wide faculty change?"
          message={
            confirm.kind === "classTeacher"
              ? SECTION_IMPACT_MESSAGE
              : `${SECTION_IMPACT_MESSAGE}\n\nAssignment: ${confirm.label}`
          }
          confirmLabel="Save section assignment"
          pending={busy}
          onClose={() => {
            if (!busy) setConfirm(null);
          }}
          onConfirm={() => {
            if (saving) return;
            const next = confirm;
            setConfirm(null);
            setSaving(true);
            startTransition(async () => {
              try {
                if (next.kind === "classTeacher") {
                  const formData = new FormData();
                  formData.set("sectionId", sectionId);
                  formData.set("facultyUserId", classTeacherUserId);
                  formData.set("reason", "Assigned from section edit form");
                  const result = await assignSectionClassTeacherAction(formData);
                  if (result.ok) {
                    toast.success(result.message);
                    reload();
                  } else {
                    toast.error(
                      academicFeedbackMessage(result.message, "Unable to save class teacher."),
                    );
                  }
                  return;
                }
                const formData = new FormData();
                formData.set("sectionId", sectionId);
                formData.set("programmeId", programmeId);
                formData.set("batchId", batchId);
                formData.set("semesterId", semesterId);
                formData.set("subjectId", next.subjectId);
                formData.set("facultyProfileId", next.facultyProfileId);
                formData.set("changeReason", "Assigned from section edit form");
                const result = await upsertSectionSubjectFacultyAction(formData);
                if (result.ok) {
                  toast.success(result.message);
                  reload();
                } else {
                  toast.error(
                    academicFeedbackMessage(result.message, "Unable to save subject faculty."),
                  );
                }
              } finally {
                setSaving(false);
              }
            });
          }}
        />
      ) : null}
    </div>
  );
}
