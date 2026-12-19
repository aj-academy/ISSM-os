"use client";

import { useMemo, useState, useTransition } from "react";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { planMutationToast } from "@/lib/feedback/mutation-toast";
import type { HrEmployeeListItem, HrSchemaStatus } from "@/server/services/hr/employees";
import type { EsslProviderConfig } from "@/lib/hr/essl-provider";
import type { HrAttendanceImportPreview, HrAttendanceImportSummary } from "@/lib/hr/attendance-import";
import {
  filterDailySummaryPreviewRows,
} from "@/lib/hr/essl-daily-summary-filter";
import type { HrDailySummaryImportPreview } from "@/lib/hr/essl-daily-summary-import";
import { paginateRows, type HrAttendanceDayRow } from "@/lib/hr/attendance-dashboard";
import type { HrPunchHistoryItem, HrVendorCompanyMapItem } from "@/server/services/hr/attendance";
import {
  approveHrVendorCompanyMapAction,
  commitHrAttendanceCsvAction,
  exportHrAttendanceDashboardCsvAction,
  listHrAttendanceDashboardAction,
  listHrEmployeePunchHistoryAction,
  listHrVendorCompanyMapsAction,
  previewHrAttendanceCsvAction,
} from "@/server/actions/hr-attendance";

const STATUS_BADGE: Record<string, string> = {
  IMPLEMENTED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  "QA VERIFIED": "bg-emerald-50 text-emerald-800 border-emerald-200",
  "DEMO ONLY": "bg-amber-50 text-amber-900 border-amber-200",
  "NOT CONNECTED": "bg-slate-100 text-slate-700 border-slate-200",
  "BLOCKED BY VENDOR": "bg-rose-50 text-rose-800 border-rose-200",
  "NOT PRODUCTION READY": "bg-rose-50 text-rose-800 border-rose-200",
  "NOT IMPLEMENTED": "bg-slate-100 text-slate-600 border-slate-200",
};

function StatusChip({ label }: { label: keyof typeof STATUS_BADGE | string }) {
  return (
    <span
      className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${STATUS_BADGE[label] ?? STATUS_BADGE["NOT IMPLEMENTED"]}`}
    >
      {label}
    </span>
  );
}

function downloadTextFile(filename: string, contents: string) {
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function SuperAdminHrWorkspace({
  schemaStatus,
  schemaMessage,
  employees,
  essl,
  initialAttendance,
}: {
  schemaStatus: HrSchemaStatus;
  schemaMessage?: string;
  employees: HrEmployeeListItem[];
  essl: EsslProviderConfig;
  initialAttendance: {
    status: string;
    rows: HrAttendanceDayRow[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    departments: string[];
    campuses?: string[];
    message?: string;
  };
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ALL");
  const [preview, setPreview] = useState<HrAttendanceImportPreview | null>(null);
  const [dailyPreview, setDailyPreview] = useState<HrDailySummaryImportPreview | null>(null);
  const [summary, setSummary] = useState<HrAttendanceImportSummary | null>(null);
  const [pendingCsvText, setPendingCsvText] = useState<string | null>(null);
  const [pendingFilename, setPendingFilename] = useState<string | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [previewSchemaStatus, setPreviewSchemaStatus] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();

  const [attQ, setAttQ] = useState("");
  const [attDepartment, setAttDepartment] = useState("ALL");
  const [attCampus, setAttCampus] = useState("ALL");
  const [attEmployeeId, setAttEmployeeId] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [attPage, setAttPage] = useState(initialAttendance.page);
  const [attRows, setAttRows] = useState(initialAttendance.rows);
  const [attTotal, setAttTotal] = useState(initialAttendance.total);
  const [attTotalPages, setAttTotalPages] = useState(initialAttendance.totalPages);
  const [attDepartments, setAttDepartments] = useState(initialAttendance.departments);
  const [attCampuses, setAttCampuses] = useState(initialAttendance.campuses ?? []);
  const [attNote, setAttNote] = useState(initialAttendance.message ?? null);
  const [historyEmployeeId, setHistoryEmployeeId] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<HrPunchHistoryItem[]>([]);
  const [historyTitle, setHistoryTitle] = useState<string | null>(null);

  const [previewFlag, setPreviewFlag] = useState("ALL");
  const [previewState, setPreviewState] = useState("ALL");
  const [previewCompanyStatus, setPreviewCompanyStatus] = useState("ALL");
  const [previewEmployeeMapped, setPreviewEmployeeMapped] = useState<"ALL" | "MAPPED" | "UNMATCHED">(
    "ALL",
  );
  const [previewDateFrom, setPreviewDateFrom] = useState("");
  const [previewDateTo, setPreviewDateTo] = useState("");
  const [previewQ, setPreviewQ] = useState("");
  const [previewPage, setPreviewPage] = useState(1);
  const [companyMaps, setCompanyMaps] = useState<HrVendorCompanyMapItem[]>([]);
  const [campusOptions, setCampusOptions] = useState<{ id: string; name: string }[]>([]);
  const [mapLabel, setMapLabel] = useState("");
  const [mapCampusId, setMapCampusId] = useState("");

  const filteredDailyRows = useMemo(() => {
    if (!dailyPreview) return [];
    return filterDailySummaryPreviewRows(dailyPreview.rows, {
      flag: previewFlag,
      validationState: previewState,
      companyMappingStatus: previewCompanyStatus,
      employeeMapped: previewEmployeeMapped,
      dateFrom: previewDateFrom || undefined,
      dateTo: previewDateTo || undefined,
      q: previewQ,
    });
  }, [
    dailyPreview,
    previewFlag,
    previewState,
    previewCompanyStatus,
    previewEmployeeMapped,
    previewDateFrom,
    previewDateTo,
    previewQ,
  ]);

  const pagedDailyPreview = useMemo(
    () => paginateRows(filteredDailyRows, previewPage, 50),
    [filteredDailyRows, previewPage],
  );

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return employees.filter((row) => {
      if (status !== "ALL" && row.employmentStatus !== status) return false;
      if (!query) return true;
      return (
        row.fullName.toLowerCase().includes(query) ||
        row.employeeCode.toLowerCase().includes(query) ||
        (row.officialEmail ?? "").toLowerCase().includes(query) ||
        (row.vendorEmployeeCode ?? "").toLowerCase().includes(query)
      );
    });
  }, [employees, q, status]);

  const canCommit =
    schemaStatus === "READY" &&
    previewSchemaStatus !== "SCHEMA_NOT_APPLIED" &&
    Boolean(pendingCsvText) &&
    Boolean(summary && summary.importableRecords > 0);

  function refreshCompanyMaps() {
    startTransition(async () => {
      const result = await listHrVendorCompanyMapsAction();
      if (!result.ok) {
        setImportNote(result.message);
        return;
      }
      setCompanyMaps(result.companyMaps ?? []);
      setCampusOptions(result.campusOptions ?? []);
    });
  }

  function refreshAttendance(nextPage = 1) {
    startTransition(async () => {
      const result = await listHrAttendanceDashboardAction({
        q: attQ,
        department: attDepartment,
        campus: attCampus,
        employeeId: attEmployeeId !== "ALL" ? attEmployeeId : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page: nextPage,
        pageSize: 20,
      });
      if (!result.ok) {
        setAttNote(result.message);
        return;
      }
      setAttRows(result.rows ?? []);
      setAttPage(result.page ?? 1);
      setAttTotal(result.total ?? 0);
      setAttTotalPages(result.totalPages ?? 1);
      setAttDepartments(result.departments ?? []);
      setAttCampuses(result.campuses ?? []);
      setAttNote(result.message ?? null);
    });
  }

  function onFileSelected(file: File | null) {
    setImportNote(null);
    setPreview(null);
    setDailyPreview(null);
    setSummary(null);
    setPendingCsvText(null);
    setPendingFilename(null);
    if (!file) return;
    if (file.size > 2_000_000) {
      setImportNote("File too large (max 2MB).");
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".txt")) {
      setImportNote("Only CSV/TXT import is enabled. Excel is not claimed verified.");
      return;
    }
    startTransition(async () => {
      const text = await file.text();
      const result = await previewHrAttendanceCsvAction({
        csvText: text,
        filename: file.name,
      });
      if (!result.ok) {
        setImportNote(result.message);
        return;
      }
      setPendingCsvText(text);
      setPendingFilename(file.name);
      setPreview(result.preview ?? null);
      setDailyPreview(result.dailyPreview ?? null);
      setSummary(result.summary ?? null);
      setPreviewSchemaStatus(result.schemaStatus ?? null);
      setPreviewPage(1);
      setPreviewFlag("ALL");
      setPreviewState("ALL");
      if (result.summary?.format === "DAILY_SUMMARY") {
        refreshCompanyMaps();
        if (result.summary.companyLabels?.length) {
          setMapLabel(result.summary.companyLabels[0] ?? "");
        }
      }
      setImportNote(
        result.schemaStatus === "SCHEMA_NOT_APPLIED"
          ? result.message ??
              "HR/eSSL attendance schema is not applied. Import writes are blocked; existing attendance history was not changed."
          : result.summary?.format === "DAILY_SUMMARY"
            ? "Daily-summary preview ready. Mapping-blocked rows are not importable until company→campus maps are approved. Vendor status is not payroll-authoritative."
            : "Preview ready. Confirm import only for authorized synthetic/test data. No Production writes.",
      );
    });
  }

  async function onApproveCompanyMap() {
    if (!mapLabel || !mapCampusId) {
      setImportNote("Select a company label and campus before saving the mapping.");
      return;
    }
    const accepted = await confirm({ action: "SAVE" });
    if (!accepted) return;
    startTransition(async () => {
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await approveHrVendorCompanyMapAction({
          vendorCompanyLabel: mapLabel,
          campusId: mapCampusId,
          confirm: true,
        });
      } catch {
        result = null;
      }
      const notice = planMutationToast(result, {
        success: "Changes saved successfully.",
        error: "Unable to save changes. Please try again.",
      });
      toast[notice.tone](notice.message);
      if (!result) {
        setImportNote(notice.message);
        return;
      }
      setImportNote(result.message ?? notice.message);
      if (result.ok) {
        refreshCompanyMaps();
        if (pendingCsvText) {
          const previewResult = await previewHrAttendanceCsvAction({
            csvText: pendingCsvText,
            filename: pendingFilename,
          });
          if (previewResult.ok) {
            setPreview(previewResult.preview ?? null);
            setDailyPreview(previewResult.dailyPreview ?? null);
            setSummary(previewResult.summary ?? null);
            setPreviewPage(1);
          }
        }
      }
    });
  }

  async function onConfirmImport() {
    if (!pendingCsvText || !canCommit) return;
    const accepted = await confirm({ action: "SAVE" });
    if (!accepted) return;
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof commitHrAttendanceCsvAction>> | null = null;
      try {
        result = await commitHrAttendanceCsvAction({
          csvText: pendingCsvText,
          filename: pendingFilename,
          confirm: true,
        });
      } catch {
        result = null;
      }
      const notice = planMutationToast(result, {
        success: "Changes saved successfully.",
        error: "Unable to save changes. Please try again.",
        partial: Boolean(result && !result.ok && result.schemaStatus === "SCHEMA_NOT_APPLIED"),
      });
      toast[notice.tone](notice.message);
      if (!result) {
        setImportNote(notice.message);
        return;
      }
      setImportNote(result.message ?? notice.message);
      if (!result.ok && result.schemaStatus === "SCHEMA_NOT_APPLIED") {
        setPreviewSchemaStatus("SCHEMA_NOT_APPLIED");
        return;
      }
      if (result.ok && result.schemaStatus === "COMMITTED") {
        setPreview(null);
        setDailyPreview(null);
        setSummary(null);
        setPendingCsvText(null);
        setPendingFilename(null);
        setPreviewSchemaStatus(null);
        refreshAttendance(1);
      }
    });
  }

  function onExportCsv() {
    startTransition(async () => {
      const result = await exportHrAttendanceDashboardCsvAction({
        q: attQ,
        department: attDepartment,
        campus: attCampus,
        employeeId: attEmployeeId !== "ALL" ? attEmployeeId : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      if (!result.ok || !result.csv) {
        setAttNote(result.message);
        return;
      }
      downloadTextFile(`hr-attendance-${new Date().toISOString().slice(0, 10)}.csv`, result.csv);
    });
  }

  function onOpenHistory(row: HrAttendanceDayRow) {
    if (!row.employeeId) {
      setAttNote("Punch history requires a mapped employee record.");
      return;
    }
    startTransition(async () => {
      const result = await listHrEmployeePunchHistoryAction({
        employeeId: row.employeeId!,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      if (!result.ok) {
        setAttNote(result.message);
        return;
      }
      setHistoryEmployeeId(row.employeeId);
      setHistoryTitle(`${row.employeeName} (${row.employeeCode})`);
      setHistoryItems(result.history ?? []);
    });
  }

  return (
    <div className="space-y-5">
      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip label="DEMO ONLY" />
          <StatusChip label="NOT PRODUCTION READY" />
          <StatusChip label="NOT CONNECTED" />
        </div>
        <p className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
          eSSL Cloud API not connected — CSV import available.
        </p>
        <p className="mt-3 text-sm text-[var(--issm-muted)]">
          HR biometric attendance uses authorized CSV import only. Academic student attendance is out of
          scope. No present/absent/late classification is computed. Payroll is not implemented.
        </p>
        {schemaMessage ? (
          <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            Schema: {schemaStatus}. {schemaMessage}
          </p>
        ) : null}
        <dl className="mt-3 grid gap-2 text-sm md:grid-cols-2">
          <div>
            <dt className="text-[var(--issm-muted)]">eSSL portal</dt>
            <dd className="font-medium">{essl.portalUrl}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">API adapter</dt>
            <dd className="font-medium">{essl.message}</dd>
          </div>
        </dl>
      </section>

      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--issm-ink)]">Employee directory</h2>
            <p className="text-sm text-[var(--issm-muted)]">
              Institution-scoped employment records with biometric code mapping.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Search name / code / email"
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Search employees"
            />
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Employment status"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="PROBATION">Probation</option>
              <option value="INACTIVE">Inactive</option>
              <option value="EXITED">Exited</option>
            </select>
          </div>
        </div>

        <div className="issm-table-wrap min-w-0 max-w-full">
          <table className="w-full min-w-[880px] text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">Code</th>
                <th className="px-3 py-2 text-left">Name</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Category</th>
                <th className="px-3 py-2 text-left">Department</th>
                <th className="px-3 py-2 text-left">Campus</th>
                <th className="px-3 py-2 text-left">eSSL code</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-[var(--issm-muted)]">
                    {schemaStatus === "SCHEMA_NOT_APPLIED"
                      ? "No HR employees yet — schema migration pending QA approval."
                      : "No employees match the current filters."}
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr key={row.id} className="border-t border-[var(--issm-line)]">
                    <td className="px-3 py-2 font-medium">{row.employeeCode}</td>
                    <td className="px-3 py-2">{row.fullName}</td>
                    <td className="px-3 py-2">{row.employmentStatus}</td>
                    <td className="px-3 py-2">{row.employmentCategory}</td>
                    <td className="px-3 py-2">{row.departmentName ?? "—"}</td>
                    <td className="px-3 py-2">{row.campusName ?? "Campus Not Assigned"}</td>
                    <td className="px-3 py-2">{row.vendorEmployeeCode ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <h2 className="text-base font-semibold text-[var(--issm-ink)]">Attendance CSV import</h2>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Secure server-side validation for raw-punch CSV and eSSL daily-summary CSV (Punch Records).
          Vendor status is preserved for review and is never used directly for payroll. Do not import
          Production salary files or unverified personal exports.
          {schemaStatus === "SCHEMA_NOT_APPLIED" || previewSchemaStatus === "SCHEMA_NOT_APPLIED"
            ? " Import commits stay blocked until the required HR/eSSL schema is applied."
            : null}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(event) => onFileSelected(event.target.files?.[0] ?? null)}
            aria-label="Attendance CSV file"
          />
          {pending ? <span className="text-sm text-[var(--issm-muted)]">Working…</span> : null}
        </div>
        {importNote ? <p className="mt-2 text-sm text-amber-900">{importNote}</p> : null}
        {summary ? (
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded border border-[var(--issm-line)] px-3 py-2">
              <dt className="text-[var(--issm-muted)]">Format</dt>
              <dd className="font-semibold">{summary.format ?? "RAW_PUNCH"}</dd>
            </div>
            <div className="rounded border border-[var(--issm-line)] px-3 py-2">
              <dt className="text-[var(--issm-muted)]">Total records</dt>
              <dd className="font-semibold">{summary.totalRecords}</dd>
            </div>
            <div className="rounded border border-[var(--issm-line)] px-3 py-2">
              <dt className="text-[var(--issm-muted)]">Valid / importable</dt>
              <dd className="font-semibold">
                {summary.validRecords} / {summary.importableRecords}
              </dd>
            </div>
            {summary.format === "DAILY_SUMMARY" ? (
              <>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Structurally valid</dt>
                  <dd className="font-semibold">{summary.structurallyValidSummaries ?? 0}</dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Mapping blocked</dt>
                  <dd className="font-semibold">{summary.mappingBlocked ?? 0}</dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Extractable punches</dt>
                  <dd className="font-semibold">{summary.extractablePunches ?? 0}</dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Ambiguous events</dt>
                  <dd className="font-semibold">{summary.ambiguousEvents ?? 0}</dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">SE markers</dt>
                  <dd className="font-semibold">{summary.seMarkers ?? 0}</dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Missing OUT records</dt>
                  <dd className="font-semibold">{summary.missingOutRecords ?? 0}</dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Company labels</dt>
                  <dd className="font-semibold">
                    {(summary.companyLabels ?? []).join(", ") || "—"}
                  </dd>
                </div>
                <div className="rounded border border-[var(--issm-line)] px-3 py-2">
                  <dt className="text-[var(--issm-muted)]">Date range</dt>
                  <dd className="font-semibold">
                    {summary.dateRange
                      ? `${summary.dateRange.from} → ${summary.dateRange.to}`
                      : "—"}
                  </dd>
                </div>
              </>
            ) : null}
            <div className="rounded border border-[var(--issm-line)] px-3 py-2">
              <dt className="text-[var(--issm-muted)]">Duplicates</dt>
              <dd className="font-semibold">{summary.duplicateRecords}</dd>
            </div>
            <div className="rounded border border-[var(--issm-line)] px-3 py-2">
              <dt className="text-[var(--issm-muted)]">Unmatched employee codes</dt>
              <dd className="font-semibold">{summary.unmatchedEmployeeCodes}</dd>
            </div>
            <div className="rounded border border-[var(--issm-line)] px-3 py-2">
              <dt className="text-[var(--issm-muted)]">Invalid timestamps / rows</dt>
              <dd className="font-semibold">{summary.invalidTimestamps}</dd>
            </div>
          </dl>
        ) : null}
        {dailyPreview ? (
          <div className="mt-3 space-y-3 text-sm">
            <div className="rounded border border-[var(--issm-line)] bg-slate-50 p-3">
              <p className="font-medium text-[var(--issm-ink)]">Company → campus mapping (GSA only)</p>
              <p className="mt-1 text-[var(--issm-muted)]">
                Approve one company label to one campus at a time. Default is not auto-mapped. No bulk
                attendance approval.
              </p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="grid gap-1">
                  <span className="text-[var(--issm-muted)]">Company label</span>
                  <select
                    value={mapLabel}
                    onChange={(event) => setMapLabel(event.target.value)}
                    className="h-9 rounded border border-[var(--issm-line)] px-3"
                    aria-label="Vendor company label"
                  >
                    <option value="">Select label</option>
                    {(summary?.companyLabels ?? []).map((label) => (
                      <option key={label} value={label}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  <span className="text-[var(--issm-muted)]">Campus</span>
                  <select
                    value={mapCampusId}
                    onChange={(event) => setMapCampusId(event.target.value)}
                    className="h-9 rounded border border-[var(--issm-line)] px-3"
                    aria-label="Campus for company map"
                  >
                    <option value="">Select campus</option>
                    {campusOptions.map((campus) => (
                      <option key={campus.id} value={campus.id}>
                        {campus.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="h-9 rounded border border-[var(--issm-line)] bg-[var(--issm-ink)] px-3 text-white disabled:bg-slate-100 disabled:text-slate-500"
                  disabled={!mapLabel || !mapCampusId || pending}
                  onClick={onApproveCompanyMap}
                >
                  Save approved map
                </button>
                <button
                  type="button"
                  className="h-9 rounded border border-[var(--issm-line)] px-3"
                  onClick={refreshCompanyMaps}
                  disabled={pending}
                >
                  Refresh maps
                </button>
              </div>
              {companyMaps.length > 0 ? (
                <ul className="mt-2 list-disc pl-5 text-[var(--issm-muted)]">
                  {companyMaps.map((row) => (
                    <li key={`${row.vendorCompanyLabel}-${row.campusId}`}>
                      {row.vendorCompanyLabel} → {row.campusName ?? "—"} ({row.mappingStatus})
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <p className="font-medium text-[var(--issm-ink)]">
              Daily summary rows ({filteredDailyRows.length} matching / {dailyPreview.rows.length} total)
            </p>
            <div className="flex flex-wrap gap-2">
              <select
                value={previewState}
                onChange={(event) => {
                  setPreviewState(event.target.value);
                  setPreviewPage(1);
                }}
                className="h-9 rounded border border-[var(--issm-line)] px-3"
                aria-label="Validation state filter"
              >
                <option value="ALL">All states</option>
                <option value="ACCEPTED">Accepted</option>
                <option value="NEEDS_REVIEW">Needs review</option>
                <option value="BLOCKED_MAPPING">Blocked mapping</option>
                <option value="UNMATCHED">Unmatched employee</option>
                <option value="DUPLICATE">Duplicate</option>
                <option value="INVALID">Invalid</option>
              </select>
              <select
                value={previewFlag}
                onChange={(event) => {
                  setPreviewFlag(event.target.value);
                  setPreviewPage(1);
                }}
                className="h-9 rounded border border-[var(--issm-line)] px-3"
                aria-label="Review flag filter"
              >
                <option value="ALL">All flags</option>
                <option value="MISSING_OUT">Missing OUT</option>
                <option value="SE_MARKER">SE marker</option>
                <option value="AMBIGUOUS_PUNCH_TOKEN">Ambiguous punch</option>
                <option value="COMPANY_UNMAPPED">Company unmapped</option>
                <option value="BLOCKED_MAPPING">Blocked mapping</option>
              </select>
              <select
                value={previewCompanyStatus}
                onChange={(event) => {
                  setPreviewCompanyStatus(event.target.value);
                  setPreviewPage(1);
                }}
                className="h-9 rounded border border-[var(--issm-line)] px-3"
                aria-label="Company mapping status filter"
              >
                <option value="ALL">All company map statuses</option>
                <option value="APPROVED">Approved</option>
                <option value="MISSING">Missing</option>
                <option value="UNREVIEWED">Unreviewed</option>
                <option value="REJECTED">Rejected</option>
              </select>
              <select
                value={previewEmployeeMapped}
                onChange={(event) => {
                  setPreviewEmployeeMapped(event.target.value as "ALL" | "MAPPED" | "UNMATCHED");
                  setPreviewPage(1);
                }}
                className="h-9 rounded border border-[var(--issm-line)] px-3"
                aria-label="Employee mapping filter"
              >
                <option value="ALL">All employee maps</option>
                <option value="MAPPED">Employee mapped</option>
                <option value="UNMATCHED">Employee unmatched</option>
              </select>
              <input
                type="date"
                value={previewDateFrom}
                onChange={(event) => {
                  setPreviewDateFrom(event.target.value);
                  setPreviewPage(1);
                }}
                className="h-9 rounded border border-[var(--issm-line)] px-3"
                aria-label="Preview date from"
              />
              <input
                type="date"
                value={previewDateTo}
                onChange={(event) => {
                  setPreviewDateTo(event.target.value);
                  setPreviewPage(1);
                }}
                className="h-9 rounded border border-[var(--issm-line)] px-3"
                aria-label="Preview date to"
              />
              <input
                value={previewQ}
                onChange={(event) => {
                  setPreviewQ(event.target.value);
                  setPreviewPage(1);
                }}
                placeholder="Search code / company / status"
                className="h-9 min-w-[220px] rounded border border-[var(--issm-line)] px-3"
                aria-label="Preview search"
              />
            </div>
            <div className="issm-table-wrap min-w-0 max-w-full">
              <table className="w-full min-w-[1100px] text-sm">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-left">Line</th>
                    <th className="px-3 py-2 text-left">Code</th>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Vendor status</th>
                    <th className="px-3 py-2 text-left">Company map</th>
                    <th className="px-3 py-2 text-left">Employee map</th>
                    <th className="px-3 py-2 text-left">Punches</th>
                    <th className="px-3 py-2 text-left">State</th>
                    <th className="px-3 py-2 text-left">Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedDailyPreview.rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-3 py-6 text-center text-[var(--issm-muted)]">
                        No daily-summary rows match the current filters.
                      </td>
                    </tr>
                  ) : (
                    pagedDailyPreview.rows.map((row) => (
                      <tr
                        key={`${row.lineNumber}-${row.summaryContentHash}`}
                        className="border-t border-[var(--issm-line)]"
                      >
                        <td className="px-3 py-2">{row.lineNumber}</td>
                        <td className="px-3 py-2">{row.vendorEmployeeCode || "—"}</td>
                        <td className="px-3 py-2">{row.attendanceDate ?? row.attendanceDateRaw}</td>
                        <td className="px-3 py-2">{row.vendorStatus || "—"}</td>
                        <td className="px-3 py-2">
                          {(row.vendorCompany || "—") + ` (${row.companyMappingStatus})`}
                        </td>
                        <td className="px-3 py-2">{row.hrEmployeeId ? "Mapped" : "Unmatched"}</td>
                        <td className="px-3 py-2">{row.extractablePunches.length}</td>
                        <td className="px-3 py-2">{row.validationState}</td>
                        <td className="px-3 py-2">{row.reviewFlags.join(", ") || "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Page {pagedDailyPreview.page} of {pagedDailyPreview.totalPages} ·{" "}
                {pagedDailyPreview.total} row{pagedDailyPreview.total === 1 ? "" : "s"}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="h-9 rounded border border-[var(--issm-line)] px-3 disabled:opacity-50"
                  disabled={pagedDailyPreview.page <= 1 || pending}
                  onClick={() => setPreviewPage((page) => Math.max(1, page - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="h-9 rounded border border-[var(--issm-line)] px-3 disabled:opacity-50"
                  disabled={pagedDailyPreview.page >= pagedDailyPreview.totalPages || pending}
                  onClick={() =>
                    setPreviewPage((page) => Math.min(pagedDailyPreview.totalPages, page + 1))
                  }
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {preview ? (
          <div className="mt-3 space-y-2 text-sm">
            <p className="font-medium text-[var(--issm-ink)]">
              {dailyPreview ? "Extractable verified punches (first 50)" : "Punch rows (first 50)"}
            </p>
            <div className="issm-table-wrap min-w-0 max-w-full">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-left">Line</th>
                    <th className="px-3 py-2 text-left">Code</th>
                    <th className="px-3 py-2 text-left">Punch</th>
                    <th className="px-3 py-2 text-left">State</th>
                    <th className="px-3 py-2 text-left">Message</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 50).map((row) => (
                    <tr key={`${row.lineNumber}-${row.contentHash}`} className="border-t border-[var(--issm-line)]">
                      <td className="px-3 py-2">{row.lineNumber}</td>
                      <td className="px-3 py-2">{row.vendorEmployeeCode || "—"}</td>
                      <td className="px-3 py-2">{row.punchedAtRaw || "—"}</td>
                      <td className="px-3 py-2">{row.validationState}</td>
                      <td className="px-3 py-2">{row.validationMessage ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              disabled={!canCommit || pending}
              onClick={onConfirmImport}
              className="h-9 rounded border border-[var(--issm-line)] bg-[var(--issm-ink)] px-3 text-sm text-white disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            >
              Confirm import ({summary?.importableRecords ?? 0} record
              {(summary?.importableRecords ?? 0) === 1 ? "" : "s"})
            </button>
          </div>
        ) : null}
      </section>

      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--issm-ink)]">Attendance records</h2>
            <p className="text-sm text-[var(--issm-muted)]">
              Punch history by employee and date. Status classification is not applied.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={attQ}
              onChange={(event) => setAttQ(event.target.value)}
              placeholder="Search name / code"
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Search attendance"
            />
            <select
              value={attDepartment}
              onChange={(event) => setAttDepartment(event.target.value)}
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Department filter"
            >
              <option value="ALL">All departments</option>
              {attDepartments.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={attCampus}
              onChange={(event) => setAttCampus(event.target.value)}
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Campus filter"
            >
              <option value="ALL">All campuses</option>
              {attCampuses.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={attEmployeeId}
              onChange={(event) => setAttEmployeeId(event.target.value)}
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Employee filter"
            >
              <option value="ALL">All employees</option>
              {employees.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.fullName} ({row.employeeCode})
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Date from"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              aria-label="Date to"
            />
            <button
              type="button"
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              onClick={() => refreshAttendance(1)}
              disabled={pending}
            >
              Apply filters
            </button>
            <button
              type="button"
              className="h-9 rounded border border-[var(--issm-line)] px-3 text-sm"
              onClick={onExportCsv}
              disabled={pending}
            >
              Export CSV
            </button>
          </div>
        </div>
        {attNote ? <p className="mb-2 text-sm text-[var(--issm-muted)]">{attNote}</p> : null}
        <div className="issm-table-wrap min-w-0 max-w-full">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">Employee</th>
                <th className="px-3 py-2 text-left">Code</th>
                <th className="px-3 py-2 text-left">Department</th>
                <th className="px-3 py-2 text-left">Campus</th>
                <th className="px-3 py-2 text-left">Date</th>
                <th className="px-3 py-2 text-left">Punches</th>
                <th className="px-3 py-2 text-left">Total</th>
                <th className="px-3 py-2 text-left">Source</th>
                <th className="px-3 py-2 text-left">Last imported</th>
                <th className="px-3 py-2 text-left">History</th>
              </tr>
            </thead>
            <tbody>
              {attRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-[var(--issm-muted)]">
                    {schemaStatus === "SCHEMA_NOT_APPLIED"
                      ? "Attendance dashboard unavailable until HR schema is applied."
                      : "No attendance records match the current filters."}
                  </td>
                </tr>
              ) : (
                attRows.map((row) => (
                  <tr key={row.key} className="border-t border-[var(--issm-line)]">
                    <td className="px-3 py-2 font-medium">{row.employeeName}</td>
                    <td className="px-3 py-2">{row.employeeCode}</td>
                    <td className="px-3 py-2">{row.departmentName ?? "—"}</td>
                    <td className="px-3 py-2">{row.campusName ?? "Campus Not Assigned"}</td>
                    <td className="px-3 py-2">{row.attendanceDate}</td>
                    <td className="px-3 py-2">{row.punchTimestamps.join(", ")}</td>
                    <td className="px-3 py-2">{row.totalPunches}</td>
                    <td className="px-3 py-2">{row.importSources.join(", ")}</td>
                    <td className="px-3 py-2">{row.lastImportedAt}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="text-sm underline disabled:no-underline disabled:text-slate-400"
                        disabled={!row.employeeId || pending}
                        onClick={() => onOpenHistory(row)}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            Page {attPage} of {attTotalPages} · {attTotal} day-row
            {attTotal === 1 ? "" : "s"}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="h-9 rounded border border-[var(--issm-line)] px-3 disabled:opacity-50"
              disabled={attPage <= 1 || pending}
              onClick={() => refreshAttendance(attPage - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="h-9 rounded border border-[var(--issm-line)] px-3 disabled:opacity-50"
              disabled={attPage >= attTotalPages || pending}
              onClick={() => refreshAttendance(attPage + 1)}
            >
              Next
            </button>
          </div>
        </div>

        {historyEmployeeId && historyTitle ? (
          <div className="mt-4 rounded border border-[var(--issm-line)] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Punch history — {historyTitle}</h3>
              <button
                type="button"
                className="text-sm underline"
                onClick={() => {
                  setHistoryEmployeeId(null);
                  setHistoryTitle(null);
                  setHistoryItems([]);
                }}
              >
                Close
              </button>
            </div>
            <div className="issm-table-wrap min-w-0 max-w-full">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-left">Punch (Asia/Kolkata)</th>
                    <th className="px-3 py-2 text-left">Raw</th>
                    <th className="px-3 py-2 text-left">Direction</th>
                    <th className="px-3 py-2 text-left">Device</th>
                    <th className="px-3 py-2 text-left">Source</th>
                    <th className="px-3 py-2 text-left">Imported</th>
                  </tr>
                </thead>
                <tbody>
                  {historyItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-[var(--issm-muted)]">
                        No punches found for this employee in the selected range.
                      </td>
                    </tr>
                  ) : (
                    historyItems.map((item) => (
                      <tr key={item.id} className="border-t border-[var(--issm-line)]">
                        <td className="px-3 py-2">{item.punchLabel}</td>
                        <td className="px-3 py-2">{item.punchedAtRaw}</td>
                        <td className="px-3 py-2">{item.punchDirection ?? "—"}</td>
                        <td className="px-3 py-2">{item.deviceCode ?? "—"}</td>
                        <td className="px-3 py-2">{item.sourceSystem}</td>
                        <td className="px-3 py-2">{item.ingestedAt}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <h2 className="text-base font-semibold">Capability board</h2>
        <ul className="mt-2 grid gap-2 text-sm md:grid-cols-2">
          <li>Employee master — <StatusChip label="IMPLEMENTED" /> UI / <StatusChip label="DEMO ONLY" /></li>
          <li>CSV import preview + confirm — <StatusChip label="IMPLEMENTED" /></li>
          <li>Attendance dashboard — <StatusChip label="IMPLEMENTED" /></li>
          <li>Live eSSL sync — <StatusChip label="NOT CONNECTED" /></li>
          <li>Attendance policy / leave — <StatusChip label="NOT IMPLEMENTED" /></li>
          <li>Payroll engine UI — <StatusChip label="NOT IMPLEMENTED" /></li>
        </ul>
      </section>
    </div>
  );
}
