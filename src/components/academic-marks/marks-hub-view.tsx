"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { MarksListView } from "@/components/academic-marks/marks-list-view";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { LOCAL_DEMO_BANNER } from "@/lib/academic/local-demo";
import type { MarksHubSheetRow } from "@/lib/academic/marks-demo-fixtures";
import { marksReportsPath } from "@/lib/academic/marks-reports";
import {
  filterMarksByBucket,
  marksBasePathForRole,
  type MarksBucket,
  type MarksEligibleAssessmentRow,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { ACADEMIC_MARK_ENTRY_STATUS_LABELS } from "@/types/academic-marks";
import { cn } from "@/lib/utils";

const ALL = "ALL";

function uniqueSorted(values: Iterable<string>) {
  return [...new Set([...values].map((v) => v.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

export function MarksHubView({
  role,
  items,
  sheetRows = [],
  demoPreview = false,
  configured,
  loadError,
  bucket,
}: {
  role: MarksWorkspaceRole;
  items: MarksEligibleAssessmentRow[];
  sheetRows?: MarksHubSheetRow[];
  demoPreview?: boolean;
  configured: boolean;
  loadError: string | null;
  bucket?: MarksBucket | null;
}) {
  const basePath = marksBasePathForRole(role);
  const [programme, setProgramme] = useState(ALL);
  const [section, setSection] = useState(ALL);
  const [subject, setSubject] = useState(ALL);
  const [faculty, setFaculty] = useState(ALL);
  const [assessment, setAssessment] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [showAssessmentWorkflow, setShowAssessmentWorkflow] = useState(Boolean(bucket));

  const filterOptions = useMemo(
    () => ({
      programmes: uniqueSorted(sheetRows.map((r) => r.programmeLabel)),
      sections: uniqueSorted(sheetRows.map((r) => r.sectionLabel)),
      subjects: uniqueSorted(sheetRows.map((r) => r.subjectLabel)),
      faculty: uniqueSorted(sheetRows.map((r) => r.facultyLabel)),
      assessments: uniqueSorted(sheetRows.map((r) => r.assessmentTitle)),
      statuses: uniqueSorted(sheetRows.map((r) => r.entryStatus)),
    }),
    [sheetRows],
  );

  const filteredRows = useMemo(() => {
    return sheetRows.filter((row) => {
      if (programme !== ALL && row.programmeLabel !== programme) return false;
      if (section !== ALL && row.sectionLabel !== section) return false;
      if (subject !== ALL && row.subjectLabel !== subject) return false;
      if (faculty !== ALL && row.facultyLabel !== faculty) return false;
      if (assessment !== ALL && row.assessmentTitle !== assessment) return false;
      if (status !== ALL && row.entryStatus !== status) return false;
      return true;
    });
  }, [sheetRows, programme, section, subject, faculty, assessment, status]);

  const columns = useMemo<IssmDataTableColumn<MarksHubSheetRow>[]>(
    () => [
      { key: "student", label: "Student", sortable: true, getValue: (r) => r.studentName },
      { key: "reg", label: "Reg No", sortable: true, getValue: (r) => r.registerNumber },
      {
        key: "programmeSection",
        label: "Programme / Section",
        sortable: true,
        getValue: (r) => `${r.programmeLabel} · ${r.sectionLabel}`,
      },
      { key: "subject", label: "Subject", sortable: true, getValue: (r) => r.subjectLabel },
      { key: "assessment", label: "Assessment", sortable: true, getValue: (r) => r.assessmentTitle },
      { key: "faculty", label: "Faculty", sortable: true, getValue: (r) => r.facultyLabel },
      {
        key: "marks",
        label: "Marks obtained",
        sortable: true,
        getValue: (r) => (r.marksObtained == null ? "" : String(r.marksObtained)),
      },
      { key: "max", label: "Max", sortable: true, getValue: (r) => String(r.maximumMarks) },
      {
        key: "status",
        label: "Status",
        sortable: true,
        getValue: (r) => ACADEMIC_MARK_ENTRY_STATUS_LABELS[r.entryStatus] ?? r.entryStatus,
      },
    ],
    [],
  );

  if (showAssessmentWorkflow || bucket) {
    const active = bucket && ["internal", "pgpm", "assessment"].includes(bucket) ? bucket : null;
    const filtered = active ? filterMarksByBucket(items, active) : items;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="compact" variant="outline" onClick={() => setShowAssessmentWorkflow(false)}>
            Back to marks sheet
          </Button>
          {active ? (
            <p className="text-[13px] text-[var(--issm-muted)]">
              Assessment workflow · {active}
            </p>
          ) : null}
        </div>
        <MarksListView
          role={role}
          items={filtered}
          configured={configured}
          loadError={loadError}
          demoPreview={demoPreview}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Marks</h1>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Student marks across programmes, subjects and assessments. Filter to find a class or
            entry status quickly.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="compact" variant="outline">
            <Link href={marksReportsPath(role)}>Reports</Link>
          </Button>
          <Button
            type="button"
            size="compact"
            variant="outline"
            onClick={() => setShowAssessmentWorkflow(true)}
          >
            Assessment workflow
          </Button>
        </div>
      </div>

      {demoPreview ? (
        <div
          role="status"
          data-demo-banner="marks"
          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-950"
        >
          {LOCAL_DEMO_BANNER}
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
        >
          {loadError}
        </div>
      ) : null}

      {!loadError ? (
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["Programme", programme, setProgramme, filterOptions.programmes],
              ["Section", section, setSection, filterOptions.sections],
              ["Subject", subject, setSubject, filterOptions.subjects],
              ["Faculty", faculty, setFaculty, filterOptions.faculty],
              ["Assessment", assessment, setAssessment, filterOptions.assessments],
              ["Status", status, setStatus, filterOptions.statuses],
            ] as const
          ).map(([label, value, onChange, options]) => (
            <label key={label} className="grid gap-1 text-[12px]">
              <span className="font-semibold text-[var(--issm-muted)]">{label}</span>
              <select
                className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-2 text-[13px]"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                data-marks-filter={label.toLowerCase()}
              >
                <option value={ALL}>All</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {label === "Status"
                      ? (ACADEMIC_MARK_ENTRY_STATUS_LABELS[
                          option as keyof typeof ACADEMIC_MARK_ENTRY_STATUS_LABELS
                        ] ?? option)
                      : option}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}

      {!loadError ? (
        <IssmDataTable
          tableId="academic-marks-hub-sheet"
          mode="client"
          rows={filteredRows}
          columns={columns}
          getRowKey={(row) => row.id}
          searchPlaceholder="Search student, reg no, subject…"
          emptyMessage={
            sheetRows.length === 0
              ? "No marks rows yet. Complete an assessment and enter marks, or use local demo preview."
              : "No marks match these filters."
          }
          tableClassName="min-w-[1100px]"
          renderRow={(row) => (
            <>
              <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">{row.studentName}</td>
              <td className="px-3 py-2 whitespace-nowrap">{row.registerNumber}</td>
              <td className="px-3 py-2">
                {row.programmeLabel} · Section {row.sectionLabel}
              </td>
              <td className="px-3 py-2">{row.subjectLabel}</td>
              <td className="px-3 py-2">{row.assessmentTitle}</td>
              <td className="px-3 py-2">{row.facultyLabel}</td>
              <td className="px-3 py-2">
                {row.marksObtained == null ? "—" : row.marksObtained}
              </td>
              <td className="px-3 py-2">{row.maximumMarks}</td>
              <td className="px-3 py-2">
                <span
                  data-entry-status={row.entryStatus}
                  className={cn(
                    "inline-flex rounded px-1.5 py-0.5 text-[12px] font-medium",
                    row.entryStatus === "PRESENT" && "bg-emerald-50 text-emerald-800",
                    row.entryStatus === "ABSENT" && "bg-rose-50 text-rose-800",
                    row.entryStatus === "NOT_EVALUATED" && "bg-slate-100 text-slate-700",
                    row.entryStatus === "WITHHELD" && "bg-amber-50 text-amber-900",
                  )}
                >
                  {ACADEMIC_MARK_ENTRY_STATUS_LABELS[row.entryStatus]}
                </span>
              </td>
            </>
          )}
        />
      ) : null}

      {!demoPreview && items.length > 0 ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          {items.length} completed assessment{items.length === 1 ? "" : "s"} ready for workflow entry.{" "}
          <Link href={`${basePath}?bucket=internal`} className="underline-offset-2 hover:underline">
            Open internal marks
          </Link>
        </p>
      ) : null}
    </div>
  );
}
