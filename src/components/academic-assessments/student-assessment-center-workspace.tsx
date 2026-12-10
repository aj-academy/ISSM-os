"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { StudentAssessmentViewAction } from "@/components/academic-assessments/student-assessment-view-action";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  AdmissionsTabs,
  type AdmissionsStatusTone,
} from "@/components/admissions/ui";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatStudentAssessmentDate,
  formatStudentAssessmentTime,
  STUDENT_ASSESSMENTS_PATH,
  type StudentAssessmentListItem,
  type StudentAssessmentSummary,
  type StudentEnrolmentContext,
} from "@/lib/academic/assessment-student";
import {
  assessmentStatusLabel,
  assessmentTypeLabel,
  formatAssessmentMaximumMarks,
} from "@/lib/academic/assessment-ui";
import { ISSM_DATA_TABLE_PAGE_SIZES, type IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

function studentStatusTone(status: AcademicAssessmentStatus): AdmissionsStatusTone {
  switch (status) {
    case "SCHEDULED":
      return "info";
    case "COMPLETED":
      return "success";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

export function StudentAssessmentCenterWorkspace({
  enrolment,
  summary,
  items,
  subjects,
  timeZone,
}: {
  enrolment: StudentEnrolmentContext;
  summary: StudentAssessmentSummary;
  items: StudentAssessmentListItem[];
  subjects: Array<{ id: string; label: string }>;
  timeZone: string | null;
}) {
  const [query, setQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");

  // Defensive filter: students must never receive DRAFT rows even in client state.
  const visibleItems = useMemo(
    () => items.filter((item) => item.status !== "DRAFT"),
    [items],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return visibleItems.filter((item) => {
      if (subjectFilter && item.subjectId !== subjectFilter) return false;
      if (!needle) return true;
      return `${item.title} ${item.subjectLabel} ${assessmentTypeLabel(item.assessmentType)} ${item.status}`
        .toLowerCase()
        .includes(needle);
    });
  }, [query, subjectFilter, visibleItems]);

  const scheduledRows = useMemo(
    () => filtered.filter((item) => item.status === "SCHEDULED"),
    [filtered],
  );
  const completedRows = useMemo(
    () => filtered.filter((item) => item.status === "COMPLETED"),
    [filtered],
  );
  const publishedCount = useMemo(
    () =>
      visibleItems.filter(
        (item) => item.status === "COMPLETED" && Boolean(item.resultsPublishedAt),
      ).length,
    [visibleItems],
  );

  const scheduledColumns = useMemo<IssmDataTableColumn<StudentAssessmentListItem>[]>(
    () => [
      {
        key: "assessment",
        label: "Assessment",
        getValue: (item) => `${item.title} ${assessmentTypeLabel(item.assessmentType)}`,
      },
      { key: "subject", label: "Subject", getValue: (item) => item.subjectLabel },
      {
        key: "date",
        label: "Date",
        getValue: (item) => formatStudentAssessmentDate(item.startsAt, timeZone),
      },
      {
        key: "time",
        label: "Time",
        getValue: (item) => formatStudentAssessmentTime(item.startsAt, timeZone),
      },
      {
        key: "max",
        label: "Max Marks",
        getValue: (item) => formatAssessmentMaximumMarks(item.maximumMarks),
      },
      {
        key: "status",
        label: "Status",
        getValue: (item) => assessmentStatusLabel(item.status),
      },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [timeZone],
  );

  const resultsColumns = useMemo<IssmDataTableColumn<StudentAssessmentListItem>[]>(
    () => [
      {
        key: "assessment",
        label: "Assessment",
        getValue: (item) => `${item.title} ${assessmentTypeLabel(item.assessmentType)}`,
      },
      { key: "subject", label: "Subject", getValue: (item) => item.subjectLabel },
      {
        key: "date",
        label: "Date",
        getValue: (item) => formatStudentAssessmentDate(item.startsAt, timeZone),
      },
      {
        key: "max",
        label: "Max Marks",
        getValue: (item) => formatAssessmentMaximumMarks(item.maximumMarks),
      },
      {
        key: "resultStatus",
        label: "Result",
        getValue: (item) =>
          item.resultsPublishedAt ? "Published" : "Pending publication",
      },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [timeZone],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search assessment or subject"
          aria-label="Search assessments"
          className="max-w-sm"
        />
        <select
          aria-label="Filter by subject"
          value={subjectFilter}
          onChange={(event) => setSubjectFilter(event.target.value)}
          className="h-9 rounded-md border border-input bg-white px-3 text-[13px] text-[var(--issm-ink)]"
        >
          <option value="">All subjects</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.label}
            </option>
          ))}
        </select>
      </div>

      <AdmissionsTabs
        syncToUrl
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <AdmissionsStatCard
                    label="Upcoming assessments"
                    value={summary.upcoming}
                    tone="brand"
                  />
                  <AdmissionsStatCard
                    label="Completed assessments"
                    value={summary.completed}
                    tone="success"
                  />
                  <AdmissionsStatCard
                    label="Published results"
                    value={publishedCount}
                    tone="success"
                  />
                  <AdmissionsStatCard
                    label="Cancelled assessments"
                    value={summary.cancelled}
                    tone="danger"
                  />
                </div>
                <AdmissionsSectionCard
                  title="Current academic enrolment"
                  description={`${enrolment.programmeLabel} · ${enrolment.batchLabel} · ${enrolment.semesterLabel} · Section ${enrolment.sectionLabel}`}
                >
                  <p className="text-sm text-[var(--issm-muted)]">
                    Only scheduled, completed, and cancelled assessments for your active section are shown.
                    Results appear only after official publication.
                  </p>
                </AdmissionsSectionCard>
              </div>
            ),
          },
          {
            id: "scheduled",
            label: "Scheduled",
            content:
              scheduledRows.length === 0 ? (
                <AdmissionsEmptyState
                  title="No scheduled assessments"
                  description="Upcoming scheduled assessments for your section will appear here."
                />
              ) : (
                <AdmissionsSectionCard title="Scheduled assessments" count={scheduledRows.length}>
                  <IssmDataTable
                    tableId="student-assessment-scheduled"
                    className="lead-desk-datatable"
                    mode="client"
                    columnSort={false}
                    rows={scheduledRows}
                    columns={scheduledColumns}
                    getRowKey={(row) => row.id}
                    defaultPageSize={25}
                    pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
                    emptyMessage="No scheduled assessments"
                    renderRow={(item) => (
                      <>
                        <td>
                          <Link
                            href={`${STUDENT_ASSESSMENTS_PATH}/${encodeURIComponent(item.id)}`}
                            className="font-semibold text-[var(--issm-ink)] hover:underline"
                          >
                            {item.title}
                          </Link>
                          <div className="text-[11px] text-[var(--issm-muted)]">
                            {assessmentTypeLabel(item.assessmentType)}
                          </div>
                        </td>
                        <td>{item.subjectLabel}</td>
                        <td className="whitespace-nowrap">
                          {formatStudentAssessmentDate(item.startsAt, timeZone)}
                        </td>
                        <td className="whitespace-nowrap">
                          {formatStudentAssessmentTime(item.startsAt, timeZone)}
                        </td>
                        <td>{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
                        <td>
                          <AdmissionsStatusBadge
                            label={assessmentStatusLabel(item.status)}
                            tone={studentStatusTone(item.status)}
                          />
                        </td>
                        <td>
                          <StudentAssessmentViewAction item={item} timeZone={timeZone} />
                        </td>
                      </>
                    )}
                  />
                </AdmissionsSectionCard>
              ),
          },
          {
            id: "results",
            label: "Results",
            content:
              completedRows.length === 0 ? (
                <AdmissionsEmptyState
                  title="No results yet"
                  description="Completed assessments appear here. Marks remain private until results are published."
                />
              ) : (
                <AdmissionsSectionCard title="Results" count={completedRows.length}>
                  <IssmDataTable
                    tableId="student-assessment-results"
                    className="lead-desk-datatable"
                    mode="client"
                    columnSort={false}
                    rows={completedRows}
                    columns={resultsColumns}
                    getRowKey={(row) => row.id}
                    defaultPageSize={25}
                    pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
                    emptyMessage="No results yet"
                    renderRow={(item) => (
                      <>
                        <td>
                          <Link
                            href={`${STUDENT_ASSESSMENTS_PATH}/${encodeURIComponent(item.id)}`}
                            className="font-semibold text-[var(--issm-ink)] hover:underline"
                          >
                            {item.title}
                          </Link>
                          <div className="text-[11px] text-[var(--issm-muted)]">
                            {assessmentTypeLabel(item.assessmentType)}
                          </div>
                        </td>
                        <td>{item.subjectLabel}</td>
                        <td className="whitespace-nowrap">
                          {formatStudentAssessmentDate(item.startsAt, timeZone)}
                        </td>
                        <td>{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
                        <td>
                          <AdmissionsStatusBadge
                            label={
                              item.resultsPublishedAt ? "Published" : "Pending publication"
                            }
                            tone={item.resultsPublishedAt ? "success" : "neutral"}
                          />
                        </td>
                        <td>
                          {item.resultsPublishedAt ? (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                href={`/academics/student/results/${encodeURIComponent(item.id)}`}
                              >
                                View Result
                              </Link>
                            </Button>
                          ) : (
                            <StudentAssessmentViewAction item={item} timeZone={timeZone} />
                          )}
                        </td>
                      </>
                    )}
                  />
                </AdmissionsSectionCard>
              ),
          },
          {
            id: "all",
            label: "All",
            content:
              filtered.length === 0 ? (
                <AdmissionsEmptyState
                  title="No assessments found"
                  description="No assessments match the current filter."
                />
              ) : (
                <AdmissionsSectionCard title="All assessments" count={filtered.length}>
                  <IssmDataTable
                    tableId="student-assessment-all"
                    className="lead-desk-datatable"
                    mode="client"
                    columnSort={false}
                    rows={filtered}
                    columns={scheduledColumns}
                    getRowKey={(row) => row.id}
                    defaultPageSize={25}
                    pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
                    emptyMessage="No assessments found"
                    renderRow={(item) => (
                      <>
                        <td>
                          <Link
                            href={`${STUDENT_ASSESSMENTS_PATH}/${encodeURIComponent(item.id)}`}
                            className="font-semibold text-[var(--issm-ink)] hover:underline"
                          >
                            {item.title}
                          </Link>
                          <div className="text-[11px] text-[var(--issm-muted)]">
                            {assessmentTypeLabel(item.assessmentType)}
                          </div>
                        </td>
                        <td>{item.subjectLabel}</td>
                        <td className="whitespace-nowrap">
                          {formatStudentAssessmentDate(item.startsAt, timeZone)}
                        </td>
                        <td className="whitespace-nowrap">
                          {formatStudentAssessmentTime(item.startsAt, timeZone)}
                        </td>
                        <td>{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
                        <td>
                          <AdmissionsStatusBadge
                            label={assessmentStatusLabel(item.status)}
                            tone={studentStatusTone(item.status)}
                          />
                        </td>
                        <td>
                          <StudentAssessmentViewAction item={item} timeZone={timeZone} />
                        </td>
                      </>
                    )}
                  />
                </AdmissionsSectionCard>
              ),
          },
        ]}
      />
    </div>
  );
}

