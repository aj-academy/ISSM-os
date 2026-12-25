"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useActionState, useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignSectionClassTeacherAction,
  closeSectionClassTeacherAction,
  loadCampusAcademicsFacultyAction,
  loadSectionClassTeacherAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";
import type { CampusFacultyOption, SectionClassTeacherDetail } from "@/types/academic-campus-setup";

function formatWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDisplayDateTime(date);
}

export function SectionClassTeacherPanel({
  sectionId,
  sectionName,
  campusName,
  faculty,
  onClose,
}: {
  sectionId: string;
  sectionName: string;
  campusName: string;
  faculty: CampusFacultyOption[];
  onClose: () => void;
}) {
  const toast = useAcademicToast();
  const [detail, setDetail] = useState<SectionClassTeacherDetail | null>(null);
  const [fetchedFaculty, setFetchedFaculty] = useState<CampusFacultyOption[]>([]);
  const facultyOptions = faculty.length > 0 ? faculty : fetchedFaculty;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadedSectionId, setLoadedSectionId] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const loading = loadedSectionId !== sectionId;

  useEffect(() => {
    let cancelled = false;
    void loadSectionClassTeacherAction(sectionId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setDetail(result.detail);
        setLoadError(null);
      } else {
        setDetail(null);
        setLoadError(result.message);
      }
      setLoadedSectionId(sectionId);
    });
    return () => {
      cancelled = true;
    };
  }, [sectionId]);

  useEffect(() => {
    if (faculty.length > 0 || fetchedFaculty.length > 0) return;
    let cancelled = false;
    void loadCampusAcademicsFacultyAction().then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setFetchedFaculty(result.faculty);
      } else {
        setLoadError((prev) => prev ?? result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [faculty.length, fetchedFaculty.length]);

  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await assignSectionClassTeacherAction(formData);
      if (next.ok) {
        toast.success("Class teacher updated.");
        const refreshed = await loadSectionClassTeacherAction(sectionId);
        if (refreshed.ok) setDetail(refreshed.detail);
        // assignSectionClassTeacherAction already revalidatePath; detail reloaded above.
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to update the class teacher. Please try again."));
      }
      return next;
    },
    null,
  );

  return (
    <AcademicDialog
      title={`Class teacher · ${sectionName}`}
      description={`Campus ${campusName}. A change closes the current row and inserts a new one.`}
      size="xl"
      onClose={onClose}
      loading={loading}
      error={loadError}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending || closing}>
            Close
          </Button>
          {detail?.current ? (
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending || closing}
              className="border-amber-300 text-amber-800 hover:bg-amber-50"
              onClick={async () => {
                if (!detail.current || closing) return;
                setClosing(true);
                try {
                  const fd = new FormData();
                  fd.set("assignmentId", detail.current.assignmentId);
                  fd.set("campusId", detail.campusId);
                  fd.set("reason", "Closed from section class teacher panel");
                  const res = await closeSectionClassTeacherAction(fd);
                  if (res.ok) {
                    toast.success("Class teacher assignment closed. Faculty profile remains active.");
                    const refreshed = await loadSectionClassTeacherAction(sectionId);
                    if (refreshed.ok) setDetail(refreshed.detail);
                  } else {
                    toast.error(academicFeedbackMessage(res.message, "Unable to close assignment."));
                  }
                } finally {
                  setClosing(false);
                }
              }}
            >
              {closing ? "Closing..." : "Close Assignment"}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="compact"
            form="class-teacher-form"
            disabled={pending || closing || !detail || facultyOptions.length === 0}
          >
            {pending ? "Saving..." : detail?.current ? "Change class teacher" : "Assign class teacher"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
          <GraduationCap className="mt-0.5 h-4 w-4 text-[var(--issm-navy)]" aria-hidden="true" />
          <div className="text-[13px]">
            <p className="font-medium text-[var(--issm-ink)]">
              {detail?.current?.facultyName ?? "No class teacher assigned"}
            </p>
            <p className="text-[var(--issm-muted)]">
              Effective from {formatWhen(detail?.current?.effectiveFrom ?? null)}
            </p>
          </div>
        </div>
        <form data-issm-confirm="save" id="class-teacher-form" action={formAction} className="space-y-3">
          <input type="hidden" name="sectionId" value={sectionId} />
          <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
            Academics faculty
            <select
              name="facultyUserId"
              required
              defaultValue={detail?.current?.facultyUserId ?? ""}
              className="mt-1 h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
            >
              <option value="">Select faculty</option>
              {facultyOptions.map((person) => (
                <option key={person.userId} value={person.userId}>
                  {person.fullName}
                  {person.employeeId ? ` · ${person.employeeId}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
            Reason
            <Input name="reason" className="mt-1 h-[34px] text-[13px]" placeholder="Optional" />
          </label>
          {result && !result.ok ? <p className="text-[13px] text-destructive">{result.message}</p> : null}
        </form>
        <div>
          <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">
            Students in this section ({detail?.students.length ?? 0})
          </h3>
          {!detail || detail.students.length === 0 ? (
            <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
              No active enrolments in this section yet.
            </p>
          ) : (
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-md border border-[var(--issm-line)] p-2">
              {detail.students.map((row) => (
                <li
                  key={row.assignmentId}
                  className="flex flex-wrap items-baseline justify-between gap-2 px-2 py-1 text-[13px]"
                >
                  <span className="font-medium text-[var(--issm-ink)]">{row.fullName}</span>
                  <span className="text-[var(--issm-muted)]">{row.registerNumber}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">History</h3>
          {detail && detail.history.length === 0 ? (
            <p className="mt-1 text-[13px] text-[var(--issm-muted)]">No closed class teacher rows.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {(detail?.history ?? []).map((row) => (
                <li key={row.assignmentId} className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-[13px]">
                  <p className="font-medium">{row.facultyName}</p>
                  <p className="text-[var(--issm-muted)]">
                    {formatWhen(row.effectiveFrom)} – {formatWhen(row.effectiveTo)} · Closed
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </AcademicDialog>
  );
}
