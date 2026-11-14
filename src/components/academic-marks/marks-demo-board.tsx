"use client";

import { useMemo, useState } from "react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  LOCAL_DEMO_BANNER,
  type MarksDemoBoardRow,
} from "@/lib/academic/marks-demo-board-public";

export function MarksDemoBoard({ rows }: { rows: MarksDemoBoardRow[] }) {
  const [programme, setProgramme] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [subject, setSubject] = useState("ALL");
  const [faculty, setFaculty] = useState("ALL");
  const [assessment, setAssessment] = useState("ALL");
  const [status, setStatus] = useState("ALL");

  const options = useMemo(() => {
    const collect = (pick: (row: MarksDemoBoardRow) => string) =>
      [...new Set(rows.map(pick))].sort((a, b) => a.localeCompare(b));
    return {
      programmes: collect((r) => r.programmeLabel),
      sections: collect((r) => r.sectionLabel),
      subjects: collect((r) => r.subjectLabel),
      faculties: collect((r) => r.facultyName),
      assessments: collect((r) => r.assessmentTitle),
      statuses: collect((r) => r.entryStatus),
    };
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (programme !== "ALL" && row.programmeLabel !== programme) return false;
      if (section !== "ALL" && row.sectionLabel !== section) return false;
      if (subject !== "ALL" && row.subjectLabel !== subject) return false;
      if (faculty !== "ALL" && row.facultyName !== faculty) return false;
      if (assessment !== "ALL" && row.assessmentTitle !== assessment) return false;
      if (status !== "ALL" && row.entryStatus !== status) return false;
      return true;
    });
  }, [rows, programme, section, subject, faculty, assessment, status]);

  const columns = useMemo<IssmDataTableColumn<MarksDemoBoardRow>[]>(
    () => [
      { key: "student", label: "Student", sortable: true, getValue: (r) => r.studentName },
      { key: "reg", label: "Reg. No.", sortable: true, getValue: (r) => r.registerNumber },
      {
        key: "class",
        label: "Programme / Section",
        sortable: true,
        getValue: (r) => `${r.programmeLabel} · ${r.sectionLabel}`,
      },
      { key: "subject", label: "Subject", sortable: true, getValue: (r) => r.subjectLabel },
      { key: "assessment", label: "Assessment", sortable: true, getValue: (r) => r.assessmentTitle },
      { key: "faculty", label: "Faculty", sortable: true, getValue: (r) => r.facultyName },
      {
        key: "marks",
        label: "Marks",
        sortable: true,
        getValue: (r) =>
          r.marksObtained == null ? r.entryStatus : `${r.marksObtained} / ${r.maximumMarks}`,
      },
      { key: "status", label: "Status", sortable: true, getValue: (r) => r.workflowStatus },
    ],
    [],
  );

  return (
    <div className="space-y-3" data-marks-demo-board>
      <div
        className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950"
        role="status"
      >
        {LOCAL_DEMO_BANNER}. Synthetic faculty-submitted marks for local review only — not written to
        QA or Production.
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["Programme", programme, setProgramme, options.programmes],
            ["Section", section, setSection, options.sections],
            ["Subject", subject, setSubject, options.subjects],
            ["Faculty", faculty, setFaculty, options.faculties],
            ["Assessment", assessment, setAssessment, options.assessments],
            ["Result status", status, setStatus, options.statuses],
          ] as const
        ).map(([label, value, setValue, opts]) => (
          <label key={label} className="grid gap-1 text-[12px]">
            <span className="font-semibold text-[var(--issm-muted)]">{label}</span>
            <select
              className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-2 text-[13px]"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            >
              <option value="ALL">All</option>
              {opts.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <IssmDataTable
        tableId="academic-marks-demo-board"
        rows={filtered}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search student, reg no, subject…"
        emptyMessage="No demo marks match these filters."
        tableClassName="min-w-[1100px]"
        renderRow={(row) => (
          <>
            <td className="px-3 py-2 font-medium">{row.studentName}</td>
            <td className="px-3 py-2">{row.registerNumber}</td>
            <td className="px-3 py-2">
              {row.programmeLabel} · Sec {row.sectionLabel}
            </td>
            <td className="px-3 py-2">{row.subjectLabel}</td>
            <td className="px-3 py-2">{row.assessmentTitle}</td>
            <td className="px-3 py-2">{row.facultyName}</td>
            <td className="px-3 py-2">
              {row.marksObtained == null
                ? row.entryStatus.replaceAll("_", " ")
                : `${row.marksObtained} / ${row.maximumMarks}`}
            </td>
            <td className="px-3 py-2">
              {row.workflowStatus}
              {row.resultsPublished ? " · Published" : ""}
            </td>
          </>
        )}
      />
    </div>
  );
}
