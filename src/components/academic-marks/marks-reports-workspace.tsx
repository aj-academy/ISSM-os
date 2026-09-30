import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { Button } from "@/components/ui/button";
import {
  MARKS_REPORT_KIND_LABELS,
  MARKS_REPORT_KINDS,
  formatStudentResultDisplay,
  marksReportsPath,
  type MarksClassSummary,
  type MarksReportKind,
  type MarksReportSheetRow,
} from "@/lib/academic/marks-reports";
import {
  markEntryStatusLabel,
  marksBasePathForRole,
  type MarksEligibleAssessmentRow,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import { ACADEMIC_ASSESSMENT_TYPE_LABELS } from "@/types/academic-assessments";
import type { AcademicAssessmentType } from "@/types/academic-assessments";

function typeLabel(type: string) {
  return ACADEMIC_ASSESSMENT_TYPE_LABELS[type as AcademicAssessmentType] ?? type;
}

function hrefFor(role: MarksWorkspaceRole, kind: MarksReportKind, assessmentId: string | null) {
  const base = marksReportsPath(role);
  const params = new URLSearchParams();
  params.set("kind", kind);
  if (assessmentId) params.set("assessmentId", assessmentId);
  return `${base}?${params.toString()}`;
}

export function MarksReportsWorkspace({
  role,
  configured,
  loadError,
  kind,
  assessmentId,
  assessments,
  rows,
  summary,
  csv,
}: {
  role: MarksWorkspaceRole;
  configured: boolean;
  loadError: string | null;
  kind: MarksReportKind;
  assessmentId: string | null;
  assessments: MarksEligibleAssessmentRow[];
  rows: MarksReportSheetRow[];
  summary: MarksClassSummary;
  csv: string;
}) {
  const backHref = marksBasePathForRole(role);

  if (!configured) {
    return (
      <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-[13px] text-[var(--issm-muted)]">
        Marks reports are unavailable until Supabase is configured.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AcademicBackLink href={backHref} label="Back to Marks" />
        {rows.length > 0 ? (
          <Button asChild size="compact" variant="outline">
            <a
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}
              download="marks-report.csv"
              data-export="csv"
            >
              Download CSV
            </a>
          </Button>
        ) : null}
      </div>

      <nav aria-label="Marks report kinds">
        <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
          {MARKS_REPORT_KINDS.map((reportKind) => {
            const current = kind === reportKind;
            return (
              <li key={reportKind}>
                <Link
                  href={hrefFor(role, reportKind, assessmentId)}
                  aria-current={current ? "page" : undefined}
                  className={`inline-flex items-center border-b-2 px-3 py-2 text-[13px] font-semibold ${
                    current
                      ? "border-[var(--issm-ink)] text-[var(--issm-ink)]"
                      : "border-transparent text-[var(--issm-muted)]"
                  }`}
                >
                  {MARKS_REPORT_KIND_LABELS[reportKind]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <form method="get" className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--issm-line)] bg-white px-3 py-3">
        <input type="hidden" name="kind" value={kind} />
        <label className="text-[12px] font-semibold text-[var(--issm-muted)]" htmlFor="assessmentId">
          Assessment filter
        </label>
        <select
          id="assessmentId"
          name="assessmentId"
          defaultValue={assessmentId ?? ""}
          className="h-9 min-w-[220px] rounded-md border border-input bg-white px-2 text-[13px]"
        >
          <option value="">All completed assessments</option>
          {assessments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <Button type="submit" size="compact">
          Apply
        </Button>
      </form>

      {loadError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {loadError}
        </p>
      ) : null}

      {kind === "class_summary" ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Total roster", summary.totalRoster],
            ["Present (numeric)", summary.presentNumeric],
            ["Absent", summary.absent],
            ["Withheld", summary.withheld],
            ["Average", summary.average ?? "—"],
            ["Highest", summary.highest ?? "—"],
            ["Lowest", summary.lowest ?? "—"],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3">
              <p className="text-[12px] font-semibold text-[var(--issm-muted)]">{label}</p>
              <p className="mt-1 text-[18px] font-semibold text-[var(--issm-ink)]">{value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {rows.length === 0 && !loadError ? (
        <div
          data-empty-state="none"
          className="rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]"
        >
          No marks rows are available for this report.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
          <table className="min-w-[960px] w-full border-collapse text-left text-[13px]">
            <thead className="bg-[#f7f8fb] text-[12px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Assessment</th>
                <th className="px-3 py-2 font-semibold">Type</th>
                <th className="px-3 py-2 font-semibold">Subject</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Register / ID</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold">Marks</th>
                <th className="px-3 py-2 font-semibold">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={`${row.assessmentId}-${row.studentProfileId}`}
                  className="border-t border-[var(--issm-line)]"
                >
                  <td className="px-3 py-2">{row.assessmentTitle}</td>
                  <td className="px-3 py-2">{typeLabel(row.assessmentType)}</td>
                  <td className="px-3 py-2">{row.subjectLabel}</td>
                  <td className="px-3 py-2">{row.studentName}</td>
                  <td className="px-3 py-2">{row.registerNumber}</td>
                  <td className="px-3 py-2">{markEntryStatusLabel(row.entryStatus)}</td>
                  <td className="px-3 py-2">
                    {formatStudentResultDisplay(
                      row.entryStatus,
                      row.marksObtained,
                      row.maximumMarks,
                    )}
                  </td>
                  <td className="px-3 py-2">{row.remarks ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
