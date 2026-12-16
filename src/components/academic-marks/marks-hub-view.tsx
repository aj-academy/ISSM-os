"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { MarksListView } from "@/components/academic-marks/marks-list-view";
import {
  MarksStandaloneRegisterPanel,
  type StandaloneMarksPanelMode,
} from "@/components/academic-marks/marks-standalone-register-panel";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import {
  ADMIN_MARKS_REPORTS_PATH,
  COORDINATOR_MARKS_REPORTS_PATH,
  FACULTY_MARKS_REPORTS_PATH,
} from "@/lib/academic/marks-reports";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { LOCAL_DEMO_BANNER } from "@/lib/academic/local-demo";
import type { MarksHubSheetRow } from "@/lib/academic/marks-demo-fixtures";
import {
  filterMarksByBucket,
  marksRowMatchesCategory,
  type MarksBucket,
  type MarksEligibleAssessmentRow,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { ACADEMIC_MARK_ENTRY_STATUS_LABELS } from "@/types/academic-marks";
import { cn } from "@/lib/utils";
import { IssmLoader } from "@/components/ux/issm-loader";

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
  liveLoadNotice = null,
  bucket,
}: {
  role: MarksWorkspaceRole;
  items: MarksEligibleAssessmentRow[];
  sheetRows?: MarksHubSheetRow[];
  demoPreview?: boolean;
  configured: boolean;
  loadError: string | null;
  liveLoadNotice?: string | null;
  bucket?: MarksBucket | null;
}) {
  const [category, setCategory] = useState<MarksBucket>(bucket ?? "internal");
  const [programme, setProgramme] = useState(ALL);
  const [section, setSection] = useState(ALL);
  const [subject, setSubject] = useState(ALL);
  const [faculty, setFaculty] = useState(ALL);
  const [assessment, setAssessment] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [showAssessmentWorkflow, setShowAssessmentWorkflow] = useState(false);
  const [selected, setSelected] = useState<MarksHubSheetRow | null>(null);
  const [standaloneMode, setStandaloneMode] = useState<StandaloneMarksPanelMode | null>(null);
  const reportsHref =
    role === "ACADEMIC_ADMIN"
      ? ADMIN_MARKS_REPORTS_PATH
      : role === "FACULTY_COORDINATOR"
        ? COORDINATOR_MARKS_REPORTS_PATH
        : FACULTY_MARKS_REPORTS_PATH;
  const shouldSoftFetch = !demoPreview && configured && !loadError && sheetRows.length === 0;
  const [fetchedRows, setFetchedRows] = useState<MarksHubSheetRow[] | null>(null);
  const [sheetLoading, setSheetLoading] = useState(shouldSoftFetch);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const liveSheetRows = fetchedRows ?? sheetRows;

  useEffect(() => {
    if (!shouldSoftFetch) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/academics/marks/hub/page", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role }),
        });
        const json = (await response.json()) as {
          ok?: boolean;
          sheetRows?: MarksHubSheetRow[];
          loadError?: string | null;
          message?: string;
        };
        if (cancelled) return;
        if (!response.ok || json.ok === false) {
          setSheetError(json.message || json.loadError || "Marks sheet could not be loaded.");
          setFetchedRows([]);
          return;
        }
        if (json.loadError) setSheetError(json.loadError);
        setFetchedRows(Array.isArray(json.sheetRows) ? json.sheetRows : []);
      } catch {
        if (!cancelled) {
          setSheetError("Marks sheet could not be loaded.");
          setFetchedRows([]);
        }
      } finally {
        if (!cancelled) setSheetLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shouldSoftFetch, role]);

  const categoryRows = useMemo(
    () => liveSheetRows.filter((row) => marksRowMatchesCategory(row, category)),
    [category, liveSheetRows],
  );

  const filterOptions = useMemo(
    () => ({
      programmes: uniqueSorted(categoryRows.map((r) => r.programmeLabel)),
      sections: uniqueSorted(categoryRows.map((r) => r.sectionLabel)),
      subjects: uniqueSorted(categoryRows.map((r) => r.subjectLabel)),
      faculty: uniqueSorted(categoryRows.map((r) => r.facultyLabel)),
      assessments: uniqueSorted(categoryRows.map((r) => r.assessmentTitle)),
      statuses: uniqueSorted(categoryRows.map((r) => r.entryStatus)),
    }),
    [categoryRows],
  );

  const filteredRows = useMemo(() => {
    return categoryRows.filter((row) => {
      if (programme !== ALL && row.programmeLabel !== programme) return false;
      if (section !== ALL && row.sectionLabel !== section) return false;
      if (subject !== ALL && row.subjectLabel !== subject) return false;
      if (faculty !== ALL && row.facultyLabel !== faculty) return false;
      if (assessment !== ALL && row.assessmentTitle !== assessment) return false;
      if (status !== ALL && row.entryStatus !== status) return false;
      return true;
    });
  }, [categoryRows, programme, section, subject, faculty, assessment, status]);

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
      { key: "view", label: "", getValue: () => "" },
    ],
    [],
  );

  if (showAssessmentWorkflow) {
    const active = bucket && ["internal", "pgpm", "mba"].includes(bucket) ? bucket : null;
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
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Independent examination marks register. Enter marks directly, download an Excel template,
          or import marks for your authorized subjects and classes.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {role === "FACULTY" ? (
            <>
              <Button
                type="button"
                size="compact"
                data-marks-action="open-enter-marks"
                onClick={() => setStandaloneMode("enter")}
              >
                Enter Marks
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                data-marks-action="open-import-workflow"
                onClick={() => setStandaloneMode("import")}
              >
                Import Marks
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                data-marks-action="open-template-download"
                onClick={() => setStandaloneMode("template")}
              >
                Download Excel Template
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => setShowAssessmentWorkflow(true)}
              >
                Manage Saved Marks ({items.length})
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="compact"
              data-marks-action="open-import-workflow"
              onClick={() => {
                setCategory((current) => (current === "internal" ? "pgpm" : current));
                setShowAssessmentWorkflow(true);
              }}
            >
              Review / Manage Marks
            </Button>
          )}
          <Button asChild type="button" size="compact" variant="outline">
            <Link href={reportsHref}>Reports</Link>
          </Button>
        </div>
      </div>

      {standaloneMode && role === "FACULTY" ? (
        <MarksStandaloneRegisterPanel
          initialMode={standaloneMode}
          onClose={() => setStandaloneMode(null)}
        />
      ) : null}

      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Marks category">
        {(
          [
            ["internal", "Internal"],
            ["pgpm", "PGPM"],
            ["mba", "MBA"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            type="button"
            size="compact"
            variant={category === id ? "default" : "outline"}
            aria-pressed={category === id}
            onClick={() => {
              setCategory(id);
              setSelected(null);
            }}
          >
            {label}
          </Button>
        ))}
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

      {liveLoadNotice ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
        >
          Live marks could not be loaded: {liveLoadNotice} The table below is local preview only and
          was not saved.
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
              ["Examination", assessment, setAssessment, filterOptions.assessments],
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

      {sheetLoading ? (
        <div className="py-6" aria-live="polite">
          <IssmLoader variant="section" label="Loading marks sheet" />
        </div>
      ) : null}
      {sheetError && !sheetLoading ? (
        <p className="text-sm text-muted-foreground" role="status">
          {sheetError}
        </p>
      ) : null}
      {!loadError && !sheetLoading ? (
        <IssmDataTable
          tableId="academic-marks-hub-sheet"
          className="lead-desk-datatable"
          mode="client"
          columnSort={false}
          rows={filteredRows}
          columns={columns}
          getRowKey={(row) => row.id}
          searchPlaceholder="Search student, reg no, subject…"
          emptyMessage={
            liveSheetRows.length === 0
              ? "No marks rows recorded yet. Use Enter / Import Marks or Review / Manage Marks to record or publish examination marks."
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
              <td className="px-3 py-2">
                <AcademicIconAction
                  label={`View marks for ${row.studentName}, ${row.registerNumber}, ${row.assessmentTitle}`}
                  icon="view"
                  data-action="VIEW"
                  data-record-id={row.id}
                  onClick={() => setSelected(row)}
                />
              </td>
            </>
          )}
        />
      ) : null}

      {selected ? (
        <div
          className="rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]"
          data-marks-detail="true"
          data-record-id={selected.id}
        >
          <p className="font-semibold">{selected.studentName}</p>
          <p>
            {selected.registerNumber} · {selected.programmeLabel} · Section {selected.sectionLabel}
          </p>
          <p>
            {selected.assessmentTitle} · {selected.subjectLabel} · {selected.facultyLabel}
          </p>
          <p>
            Marks {selected.marksObtained == null ? "not entered" : selected.marksObtained} /{" "}
            {selected.maximumMarks} · {ACADEMIC_MARK_ENTRY_STATUS_LABELS[selected.entryStatus]}
          </p>
          <p className="text-[12px] text-[var(--issm-muted)]">
            {selected.entryStatus === "ABSENT"
              ? "Absent is not a score of zero."
              : selected.marksObtained == null
                ? "Unentered marks stay blank."
                : "Recorded from the faculty marks row."}
          </p>
        </div>
      ) : null}

      {!demoPreview && items.length > 0 ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          {items.length} examination{items.length === 1 ? "" : "s"} ready in Marks workflow.{" "}
          <button
            type="button"
            onClick={() => setShowAssessmentWorkflow(true)}
            className="font-medium text-[var(--issm-ink)] underline-offset-2 hover:underline"
          >
            Open marks workflow
          </button>
        </p>
      ) : null}
    </div>
  );
}
