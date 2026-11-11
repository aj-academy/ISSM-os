"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignSectionClassTeacherAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";
import type { CampusFacultyOption } from "@/types/academic-campus-setup";

type Option = {
  id: string;
  label: string;
  programmeId?: string;
  batchId?: string;
  semesterId?: string | null;
};
type BatchOption = Option & { programmeId: string; academicYearId?: string | null };
type SectionOption = Option & {
  batchId: string;
  semesterId: string;
  academicYearId?: string | null;
};

export function MappingCreateDialog({
  options,
  canManageClassTeacher = false,
  campusFaculty = [],
  primaryActionLabel = "Add Assignment",
}: {
  options: {
    faculty: Option[];
    programmes: Option[];
    academicYears?: Option[];
    batches: BatchOption[];
    semesters: Array<Option & { programmeId: string; sequenceNo?: number }>;
    sections: SectionOption[];
    subjects: Array<Option & { programmeId?: string; semesterId?: string | null }>;
  };
  canManageClassTeacher?: boolean;
  campusFaculty?: CampusFacultyOption[];
  /** Coordinator subject-only create uses a clearer CTA than Admin dual-mode Add. */
  primaryActionLabel?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"SUBJECT" | "CLASS_TEACHER">("SUBJECT");
  const [programmeId, setProgrammeId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");

  useEffect(() => {
    if (!open) return;
    function onSaved(event: Event) {
      const detail = (event as CustomEvent<{ ok?: boolean }>).detail;
      if (detail?.ok) {
        setOpen(false);
        router.refresh();
      }
    }
    window.addEventListener("issm:mapping-assignment-saved", onSaved);
    return () => window.removeEventListener("issm:mapping-assignment-saved", onSaved);
  }, [open, router]);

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
  const semesters = useMemo(
    () => options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const sections = useMemo(
    () =>
      options.sections.filter((row) => {
        if (batchId && row.batchId !== batchId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        if (academicYearId && row.academicYearId && row.academicYearId !== academicYearId) {
          return false;
        }
        return true;
      }),
    [options.sections, batchId, semesterId, academicYearId],
  );

  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await assignSectionClassTeacherAction(formData);
      if (next.ok) {
        toast.success("Class teacher assignment saved.");
        setOpen(false);
        router.refresh();
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to assign class teacher."));
      }
      return next;
    },
    null,
  );

  function resetCascade() {
    setProgrammeId("");
    setAcademicYearId("");
    setBatchId("");
    setSemesterId("");
    setSectionId("");
  }

  return (
    <>
      <Button
        size="compact"
        type="button"
        onClick={() => {
          resetCascade();
          setMode("SUBJECT");
          setOpen(true);
        }}
      >
        {primaryActionLabel}
      </Button>
      {open ? (
        <AcademicDialog
          title={
            canManageClassTeacher ? "Add teaching assignment" : "Assign subject faculty"
          }
          size="workspace"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              {mode === "SUBJECT" ? (
                <Button type="submit" size="compact" form="assignment-form">
                  Create
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="compact"
                  form="class-teacher-assignment-form"
                  disabled={pending || !sectionId || campusFaculty.length === 0}
                >
                  {pending ? "Saving..." : "Assign class teacher"}
                </Button>
              )}
            </>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Button
              type="button"
              size="compact"
              variant={mode === "SUBJECT" ? "default" : "outline"}
              onClick={() => setMode("SUBJECT")}
            >
              Subject Faculty
            </Button>
            {canManageClassTeacher ? (
              <Button
                type="button"
                size="compact"
                variant={mode === "CLASS_TEACHER" ? "default" : "outline"}
                onClick={() => setMode("CLASS_TEACHER")}
              >
                Class Teacher
              </Button>
            ) : null}
          </div>

          {mode === "SUBJECT" ? (
            <AssignmentForm options={options} formId="assignment-form" hideSubmit />
          ) : (
            <form id="class-teacher-assignment-form" action={formAction} className="grid gap-3 sm:grid-cols-2">
              <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
                Assign or replace the active class teacher for a section. Replacing closes the
                previous assignment and keeps history. Ending without a replacement is not supported
                by the current RPC.
              </p>
              <label className="grid gap-1 text-[13px]">
                <span>Programme</span>
                <select
                  className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
                  value={programmeId}
                  onChange={(event) => {
                    setProgrammeId(event.target.value);
                    setBatchId("");
                    setSemesterId("");
                    setSectionId("");
                  }}
                  required
                >
                  <option value="">Select…</option>
                  {options.programmes.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[13px]">
                <span>Academic year</span>
                <select
                  className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
                  value={academicYearId}
                  onChange={(event) => {
                    setAcademicYearId(event.target.value);
                    setBatchId("");
                    setSectionId("");
                  }}
                >
                  <option value="">Any</option>
                  {(options.academicYears ?? []).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[13px]">
                <span>Batch</span>
                <select
                  className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
                  value={batchId}
                  disabled={!programmeId}
                  onChange={(event) => {
                    setBatchId(event.target.value);
                    setSectionId("");
                  }}
                  required
                >
                  <option value="">{programmeId ? "Select…" : "Select programme first"}</option>
                  {batches.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[13px]">
                <span>Semester</span>
                <select
                  className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
                  value={semesterId}
                  disabled={!programmeId}
                  onChange={(event) => {
                    setSemesterId(event.target.value);
                    setSectionId("");
                  }}
                  required
                >
                  <option value="">{programmeId ? "Select…" : "Select programme first"}</option>
                  {semesters.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[13px] sm:col-span-2">
                <span>Section</span>
                <select
                  name="sectionId"
                  className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
                  value={sectionId}
                  disabled={!batchId || !semesterId}
                  onChange={(event) => setSectionId(event.target.value)}
                  required
                >
                  <option value="">
                    {batchId && semesterId ? "Select…" : "Select batch and semester first"}
                  </option>
                  {sections.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[13px] sm:col-span-2">
                <span>Faculty</span>
                <select
                  name="facultyUserId"
                  required
                  className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
                  defaultValue=""
                >
                  <option value="">Select faculty</option>
                  {campusFaculty.map((person) => (
                    <option key={person.userId} value={person.userId}>
                      {person.fullName}
                      {person.employeeId ? ` · ${person.employeeId}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[13px] sm:col-span-2">
                <span>Reason (optional)</span>
                <Input name="reason" className="h-[34px] text-[13px]" placeholder="Optional" />
              </label>
              {result && !result.ok ? (
                <p className="sm:col-span-2 text-[13px] text-destructive">{result.message}</p>
              ) : null}
            </form>
          )}
        </AcademicDialog>
      ) : null}
    </>
  );
}
