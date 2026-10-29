"use client";

import Link from "next/link";
import { useState } from "react";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  STUDENT_RESULTS_PATH,
  formatStudentResultDisplay,
} from "@/lib/academic/marks-reports";
import { markEntryStatusLabel } from "@/lib/academic/marks-ui";
import type { StudentPublishedResult } from "@/server/services/academic-marks/service";
import { ACADEMIC_ASSESSMENT_TYPE_LABELS } from "@/types/academic-assessments";
import type { AcademicAssessmentType } from "@/types/academic-assessments";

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

export function StudentResultsListView({
  configured,
  loadError,
  items,
}: {
  configured: boolean;
  loadError: string | null;
  items: StudentPublishedResult[];
}) {
  const [selected, setSelected] = useState<StudentPublishedResult | null>(null);

  if (!configured) {
    return (
      <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-[13px] text-[var(--issm-muted)]">
        Results are unavailable until Supabase is configured.
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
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
        <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
          No published results are available yet.
        </p>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Results appear here after your institution publishes them.
        </p>
        <Link
          href="/academics/student/assessments"
          className="text-[13px] font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
        >
          View assessments
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-[var(--issm-muted)]">
        Published assessment results for your student record.
      </p>
      <div className="issm-table-scroll hidden rounded-md border border-[var(--issm-line)] bg-white md:block">
        <table className="min-w-[820px] w-full border-collapse text-left text-[13px]">
          <thead className="bg-[#f7f8fb] text-[12px] uppercase tracking-wide text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Assessment</th>
              <th className="px-3 py-2 font-semibold">Type</th>
              <th className="px-3 py-2 font-semibold">Subject</th>
              <th className="px-3 py-2 font-semibold">Date</th>
              <th className="px-3 py-2 font-semibold">Maximum</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Marks</th>
              <th className="px-3 py-2 font-semibold">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.assessmentId} className="border-t border-[var(--issm-line)]">
                <td className="px-3 py-2 font-medium">{item.title}</td>
                <td className="px-3 py-2">{typeLabel(item.assessmentType)}</td>
                <td className="px-3 py-2">{item.subjectLabel}</td>
                <td className="px-3 py-2 whitespace-nowrap">{formatDate(item.startsAt)}</td>
                <td className="px-3 py-2">{item.maximumMarks}</td>
                <td className="px-3 py-2">{markEntryStatusLabel(item.entryStatus)}</td>
                <td className="px-3 py-2">
                  {formatStudentResultDisplay(
                    item.entryStatus,
                    item.marksObtained,
                    item.maximumMarks,
                  )}
                </td>
                <td className="px-3 py-2">
                  <AcademicIconAction
                    label={`View ${item.title}`}
                    icon="view"
                    data-action="VIEW"
                    onClick={() => setSelected(item)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden" aria-label="Published results">
        {items.map((item) => (
          <li
            key={item.assessmentId}
            className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-[14px] font-semibold text-[var(--issm-ink)]">{item.title}</p>
              <span className="shrink-0 text-[12px] font-semibold text-[var(--issm-muted)]">
                {markEntryStatusLabel(item.entryStatus)}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-[var(--issm-muted)]">Type</dt>
              <dd>{typeLabel(item.assessmentType)}</dd>
              <dt className="text-[var(--issm-muted)]">Subject</dt>
              <dd>{item.subjectLabel}</dd>
              <dt className="text-[var(--issm-muted)]">Date</dt>
              <dd>{formatDate(item.startsAt)}</dd>
              <dt className="text-[var(--issm-muted)]">Marks</dt>
              <dd>
                {formatStudentResultDisplay(
                  item.entryStatus,
                  item.marksObtained,
                  item.maximumMarks,
                )}
              </dd>
            </dl>
            <div className="flex justify-end">
              <AcademicIconAction
                label={`View ${item.title}`}
                icon="view"
                data-action="VIEW"
                className="issm-touch"
                onClick={() => setSelected(item)}
              />
            </div>
          </li>
        ))}
      </ul>

      {selected ? (
        <AcademicsLargeModal title={selected.title} onClose={() => setSelected(null)}>
          <StudentResultDetailView item={selected} />
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}

export function StudentResultDetailView({ item }: { item: StudentPublishedResult }) {
  return (
    <div className="space-y-3 rounded-md border border-[var(--issm-line)] bg-white px-4 py-4">
      <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">{item.title}</h2>
      <dl className="grid gap-2 text-[13px] sm:grid-cols-2">
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Type</dt>
          <dd>{typeLabel(item.assessmentType)}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Subject</dt>
          <dd>{item.subjectLabel}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Assessment date</dt>
          <dd>{formatDate(item.startsAt)}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Maximum marks</dt>
          <dd>{item.maximumMarks}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Result status</dt>
          <dd>{markEntryStatusLabel(item.entryStatus)}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Marks</dt>
          <dd>
            {formatStudentResultDisplay(item.entryStatus, item.marksObtained, item.maximumMarks)}
          </dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-[var(--issm-muted)]">Published</dt>
          <dd>{formatDate(item.resultsPublishedAt)}</dd>
        </div>
      </dl>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Deep link:{" "}
        <Link className="underline" href={`${STUDENT_RESULTS_PATH}/${item.assessmentId}`}>
          open full page
        </Link>
      </p>
    </div>
  );
}
