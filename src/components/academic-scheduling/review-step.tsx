"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  schedulingHref,
  type AcademicSchedulingContext,
  type SchedulingStepState,
} from "@/lib/academic-scheduling";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";

export function ReviewStep({
  basePath,
  context,
  labels,
  assignments,
  timetableEntryCount,
  publishedCount,
  draftCount,
  progress,
  loadError,
}: {
  basePath: string;
  context: AcademicSchedulingContext;
  labels: {
    programme: string;
    academicYear: string;
    batch: string;
    semester: string;
    section: string;
  };
  assignments: TeachingAssignmentRow[];
  timetableEntryCount: number;
  publishedCount: number;
  draftCount: number;
  progress: Record<"allocate" | "timetable", SchedulingStepState>;
  loadError?: string;
}) {
  const subjectActive = assignments.filter(
    (row) => row.assignmentType === "SUBJECT" && row.status === "ACTIVE",
  );
  const classTeacher = assignments.filter(
    (row) => row.assignmentType === "CLASS_TEACHER" && row.status === "ACTIVE",
  );

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Review class schedule</h2>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Publishing stays on the timetable class controls.
        </p>
        {loadError ? (
          <p className="mt-2 text-[13px] text-destructive" role="alert">
            {loadError}
          </p>
        ) : null}
        <dl className="mt-3 grid gap-2 text-[13px] sm:grid-cols-2">
          <Item label="Programme" value={labels.programme} />
          <Item label="Academic year" value={labels.academicYear} />
          <Item label="Batch" value={labels.batch} />
          <Item label="Semester" value={labels.semester} />
          <Item label="Section" value={labels.section} />
        </dl>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric
          label="Subject faculty"
          value={`${progress.allocate === "complete" ? "Complete" : progress.allocate === "error" ? "Error" : "Incomplete"} · ${subjectActive.length} active`}
        />
        <Metric label="Class teacher" value={classTeacher.length > 0 ? "Assigned" : "None"} />
        <Metric
          label="Timetable"
          value={`${progress.timetable === "complete" ? "Complete" : progress.timetable === "error" ? "Error" : "Incomplete"} · ${publishedCount} published, ${draftCount} draft`}
        />
      </div>
      {timetableEntryCount === 0 && progress.timetable !== "error" ? (
        <p className="text-[13px] text-muted-foreground" role="status">
          No timetable entries for this class yet.
        </p>
      ) : null}

      <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
        <h3 className="text-[14px] font-semibold">Active subject faculty</h3>
        {subjectActive.length === 0 ? (
          <p className="mt-2 text-[13px] text-muted-foreground">
            No active subject faculty for this section yet.
          </p>
        ) : (
          <ul className="mt-2 space-y-1 text-[13px]">
            {subjectActive.map((row) => (
              <li key={row.id}>
                <span className="font-medium text-[var(--issm-navy)]">{row.subjectName}</span>
                {" — "}
                {row.facultyName}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild size="compact" variant="outline">
          <Link href={schedulingHref(basePath, "allocate", context)}>Edit allocations</Link>
        </Button>
        <Button asChild size="compact" variant="outline">
          <Link href={schedulingHref(basePath, "timetable", context)}>Open timetable</Link>
        </Button>
        <Button asChild size="compact">
          <Link href={schedulingHref(basePath, "class", context)}>Change class</Link>
        </Button>
      </div>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="font-medium text-[var(--issm-ink)]">{value || "—"}</dd>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-[15px] font-semibold text-[var(--issm-ink)]">{value}</p>
    </div>
  );
}
