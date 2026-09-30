import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  marksBasePathForRole,
  marksListDisplayLabel,
  marksListDisplayStatus,
  marksPublishedLabel,
  type MarksEligibleAssessmentRow,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import { marksReportsPath } from "@/lib/academic/marks-reports";
import { ACADEMIC_ASSESSMENT_TYPE_LABELS } from "@/types/academic-assessments";
import type { AcademicAssessmentType } from "@/types/academic-assessments";

const EMPTY: Record<MarksWorkspaceRole, string> = {
  ACADEMIC_ADMIN: "No completed assessments are ready for marks entry yet.",
  FACULTY_COORDINATOR: "No completed assessments are available in your academic scope.",
  FACULTY: "No completed assessments are available for your assigned subjects.",
};

function typeLabel(type: string) {
  return ACADEMIC_ASSESSMENT_TYPE_LABELS[type as AcademicAssessmentType] ?? type;
}

function formatDate(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function MarksListView({
  role,
  items,
  configured,
  loadError,
}: {
  role: MarksWorkspaceRole;
  items: MarksEligibleAssessmentRow[];
  configured: boolean;
  loadError: string | null;
}) {
  const basePath = marksBasePathForRole(role);

  if (!configured) {
    return (
      <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-[13px] text-[var(--issm-muted)]">
        Marks is unavailable until Supabase is configured.
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
      >
        {loadError}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div
        data-empty-state="none"
        className="flex flex-col items-center gap-2 rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-10 text-center"
      >
        <p className="text-[14px] font-semibold text-[var(--issm-ink)]">{EMPTY[role]}</p>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Complete an assessment first, then open Marks to enter results.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[var(--issm-muted)]">
          Enter, submit, and review marks for completed assessments. Results stay hidden from students
          until an Academic Admin publishes them.
        </p>
        <Button asChild size="compact" variant="outline">
          <Link href={marksReportsPath(role)}>Reports</Link>
        </Button>
      </div>
      <div className="overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
        <table className="min-w-[960px] w-full border-collapse text-left text-[13px]">
          <thead className="bg-[#f7f8fb] text-[12px] uppercase tracking-wide text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Assessment</th>
              <th className="px-3 py-2 font-semibold">Type</th>
              <th className="px-3 py-2 font-semibold">Subject</th>
              <th className="px-3 py-2 font-semibold">Class / Section</th>
              <th className="px-3 py-2 font-semibold">Date</th>
              <th className="px-3 py-2 font-semibold">Max</th>
              <th className="px-3 py-2 font-semibold">Marks status</th>
              <th className="px-3 py-2 font-semibold">Published</th>
              <th className="px-3 py-2 font-semibold">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const display = marksListDisplayStatus(item.marksStatus);
              return (
                <tr key={item.id} className="border-t border-[var(--issm-line)]">
                  <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">{item.title}</td>
                  <td className="px-3 py-2">{typeLabel(item.assessmentType)}</td>
                  <td className="px-3 py-2">{item.subjectLabel}</td>
                  <td className="px-3 py-2">
                    {item.programmeLabel} · {item.batchLabel} · {item.semesterLabel} · Section{" "}
                    {item.sectionLabel}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDate(item.startsAt)}</td>
                  <td className="px-3 py-2">{item.maximumMarks}</td>
                  <td className="px-3 py-2">
                    <span data-marks-status={display}>{marksListDisplayLabel(display)}</span>
                  </td>
                  <td className="px-3 py-2">{marksPublishedLabel(item.resultsPublishedAt)}</td>
                  <td className="px-3 py-2">
                    <Button asChild size="compact" variant="outline">
                      <Link href={`${basePath}/${item.id}`}>Open</Link>
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
