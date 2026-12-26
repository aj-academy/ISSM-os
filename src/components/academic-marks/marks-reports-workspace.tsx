"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
  type MarksEligibleAssessmentRow,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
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

function isPlainLeftClick(event: React.MouseEvent<HTMLAnchorElement>) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

type CachedMarksReport = {
  kind: MarksReportKind;
  assessmentId: string | null;
  rows: MarksReportSheetRow[];
  summary: MarksClassSummary;
  csv: string;
  loadError: string | null;
};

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
  deskAuthKey = "session",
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
  deskAuthKey?: string;
}) {
  const [liveKind, setLiveKind] = useState(kind);
  const [liveAssessmentId, setLiveAssessmentId] = useState(assessmentId);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(assessmentId ?? "");
  const [liveRows, setLiveRows] = useState(rows);
  const [liveSummary, setLiveSummary] = useState(summary);
  const [liveCsv, setLiveCsv] = useState(csv);
  const [liveError, setLiveError] = useState(loadError);
  const [softPending, setSoftPending] = useState(false);

  const pageCacheRef = useRef(
    new SoftDeskPageCache<CachedMarksReport>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);

  const [serverSnap, setServerSnap] = useState({
    kind,
    assessmentId,
    rows,
    summary,
    csv,
    loadError,
  });
  if (
    kind !== serverSnap.kind ||
    assessmentId !== serverSnap.assessmentId ||
    rows !== serverSnap.rows ||
    summary !== serverSnap.summary ||
    csv !== serverSnap.csv ||
    loadError !== serverSnap.loadError
  ) {
    setServerSnap({ kind, assessmentId, rows, summary, csv, loadError });
    setLiveKind(kind);
    setLiveAssessmentId(assessmentId);
    setSelectedAssessmentId(assessmentId ?? "");
    setLiveRows(rows);
    setLiveSummary(summary);
    setLiveCsv(csv);
    setLiveError(loadError);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-marks-reports-${role.toLowerCase()}` },
      { kind: serverSnap.kind, assessmentId: serverSnap.assessmentId ?? "" },
    );
    cache.set(key, {
      rows: [
        {
          kind: serverSnap.kind,
          assessmentId: serverSnap.assessmentId,
          rows: serverSnap.rows,
          summary: serverSnap.summary,
          csv: serverSnap.csv,
          loadError: serverSnap.loadError,
        },
      ],
      total: serverSnap.rows.length,
      totalExact: true,
    });
  }, [deskAuthKey, role, serverSnap]);

  async function loadMarksReportSoft(
    nextKind: MarksReportKind,
    nextAssessmentId: string | null,
  ) {
    const cleanAssessmentId = nextAssessmentId?.trim() || null;
    softReplaceUrl(hrefFor(role, nextKind, cleanAssessmentId));
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-marks-reports-${role.toLowerCase()}` },
      { kind: nextKind, assessmentId: cleanAssessmentId ?? "" },
    );
    const cached = pageCacheRef.current.get(key);
    if (cached?.rows[0]) {
      setLiveKind(cached.rows[0].kind);
      setLiveAssessmentId(cached.rows[0].assessmentId);
      setSelectedAssessmentId(cached.rows[0].assessmentId ?? "");
      setLiveRows(cached.rows[0].rows);
      setLiveSummary(cached.rows[0].summary);
      setLiveCsv(cached.rows[0].csv);
      setLiveError(cached.rows[0].loadError);
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setSoftPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/marks/reports/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role,
            kind: nextKind,
            assessmentId: cleanAssessmentId ?? "",
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          kind?: MarksReportKind;
          assessmentId?: string | null;
          rows?: MarksReportSheetRow[];
          summary?: MarksClassSummary;
          csv?: string;
          loadError?: string | null;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Marks reports could not be loaded.");
        }
        const resolved: CachedMarksReport = {
          kind: json.kind ?? nextKind,
          assessmentId: json.assessmentId ?? cleanAssessmentId,
          rows: json.rows ?? [],
          summary: json.summary ?? liveSummary,
          csv: json.csv ?? "",
          loadError: json.loadError ?? null,
        };
        return {
          rows: [resolved],
          total: resolved.rows.length,
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry?.rows[0]) return;
      setLiveKind(entry.rows[0].kind);
      setLiveAssessmentId(entry.rows[0].assessmentId);
      setSelectedAssessmentId(entry.rows[0].assessmentId ?? "");
      setLiveRows(entry.rows[0].rows);
      setLiveSummary(entry.rows[0].summary);
      setLiveCsv(entry.rows[0].csv);
      setLiveError(entry.rows[0].loadError);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      setLiveError("Marks reports could not be loaded.");
    } finally {
      if (gen === fetchGenRef.current) setSoftPending(false);
    }
  }

  if (!configured) {
    return (
      <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-[13px] text-[var(--issm-muted)]">
        This page cannot be loaded right now. Try again later or contact your administrator.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {liveRows.length > 0 ? (
          <Button asChild size="compact" variant="outline">
            <a
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(liveCsv)}`}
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
            const current = liveKind === reportKind;
            const href = hrefFor(role, reportKind, liveAssessmentId);
            return (
              <li key={reportKind}>
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  onClick={(event) => {
                    if (!isPlainLeftClick(event)) return;
                    event.preventDefault();
                    void loadMarksReportSoft(reportKind, liveAssessmentId);
                  }}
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

      <form
        method="get"
        onSubmit={(event) => {
          event.preventDefault();
          void loadMarksReportSoft(liveKind, selectedAssessmentId || null);
        }}
        className="issm-stack rounded-md border border-[var(--issm-line)] bg-white px-3 py-3"
      >
        <input type="hidden" name="kind" value={liveKind} />
        <label className="text-[12px] font-semibold text-[var(--issm-muted)]" htmlFor="assessmentId">
          Assessment filter
        </label>
        <select
          id="assessmentId"
          name="assessmentId"
          value={selectedAssessmentId}
          onChange={(event) => setSelectedAssessmentId(event.target.value)}
          className="h-9 min-w-[220px] rounded-md border border-input bg-white px-2 text-[13px]"
        >
          <option value="">All completed assessments</option>
          {assessments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <Button type="submit" size="compact" disabled={softPending}>
          Apply
        </Button>
      </form>

      {softPending ? (
        <p className="text-[12px] text-[var(--issm-muted)]" role="status">
          Updating marks report…
        </p>
      ) : null}

      {liveError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {liveError}
        </p>
      ) : null}

      {liveKind === "class_summary" ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Total roster", liveSummary.totalRoster],
            ["Present (numeric)", liveSummary.presentNumeric],
            ["Absent", liveSummary.absent],
            ["Withheld", liveSummary.withheld],
            ["Average", liveSummary.average ?? "—"],
            ["Highest", liveSummary.highest ?? "—"],
            ["Lowest", liveSummary.lowest ?? "—"],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3">
              <p className="text-[12px] font-semibold text-[var(--issm-muted)]">{label}</p>
              <p className="mt-1 text-[18px] font-semibold text-[var(--issm-ink)]">{value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {liveRows.length === 0 && !liveError ? (
        <div
          data-empty-state="none"
          className="rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]"
        >
          No marks rows are available for this report.
        </div>
      ) : (
        <div className="issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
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
              {liveRows.map((row) => (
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
