"use client";

import { useMemo, useState, useTransition } from "react";
import type { HrEmployeeListItem, HrSchemaStatus } from "@/server/services/hr/employees";
import type { EsslProviderConfig } from "@/lib/hr/essl-provider";
import {
  previewAttendanceImport,
  type HrAttendanceImportPreview,
} from "@/lib/hr/attendance-import";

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

export function SuperAdminHrWorkspace({
  schemaStatus,
  schemaMessage,
  employees,
  essl,
}: {
  schemaStatus: HrSchemaStatus;
  schemaMessage?: string;
  employees: HrEmployeeListItem[];
  essl: EsslProviderConfig;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ALL");
  const [preview, setPreview] = useState<HrAttendanceImportPreview | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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

  function onFileSelected(file: File | null) {
    setImportNote(null);
    setPreview(null);
    if (!file) return;
    if (file.size > 2_000_000) {
      setImportNote("File too large (max 2MB for preview).");
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".txt")) {
      setImportNote("Only CSV/TXT preview is enabled. Excel support is prepared but not claimed verified.");
      return;
    }
    startTransition(async () => {
      const text = await file.text();
      const codeMap = new Map(
        employees
          .filter((row) => row.vendorEmployeeCode)
          .map((row) => [row.vendorEmployeeCode!.toLowerCase(), row.id]),
      );
      const next = previewAttendanceImport({
        sourceSystem: "SYNTHETIC_TEST",
        csvText: text,
        employeeCodeToId: codeMap,
      });
      setPreview(next);
      setImportNote(
        "Preview only — commit to QA requires approved schema migration and explicit confirmation. No Production writes.",
      );
    });
  }

  return (
    <div className="space-y-5">
      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip label="DEMO ONLY" />
          <StatusChip label="NOT PRODUCTION READY" />
          <StatusChip label={essl.status === "NOT_CONFIGURED" ? "NOT CONNECTED" : "BLOCKED BY VENDOR"} />
        </div>
        <p className="mt-3 text-sm text-[var(--issm-muted)]">
          HR foundation for employee directory and biometric CSV preview. Academic student attendance is
          out of scope. Live eSSL sync is not connected. Statutory payroll calculations are not implemented.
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
              Institution-scoped employment records (not faculty directory reuse).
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
        <h2 className="text-base font-semibold text-[var(--issm-ink)]">Attendance CSV import preview</h2>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Read-only preview with validation, dedupe, and unmatched-code reporting. Commit is disabled until QA
          migration approval. Do not upload Production salary or real personal exports into fixtures.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(event) => onFileSelected(event.target.files?.[0] ?? null)}
            aria-label="Attendance CSV file"
          />
          {pending ? <span className="text-sm text-[var(--issm-muted)]">Parsing…</span> : null}
        </div>
        {importNote ? <p className="mt-2 text-sm text-amber-900">{importNote}</p> : null}
        {preview ? (
          <div className="mt-3 space-y-2 text-sm">
            <p>
              Accepted {preview.acceptedCount} · Duplicates {preview.duplicateCount} · Unmatched{" "}
              {preview.unmatchedCount} · Invalid {preview.invalidCount}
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
              disabled
              className="h-9 cursor-not-allowed rounded border border-[var(--issm-line)] bg-slate-100 px-3 text-sm text-slate-500"
            >
              Commit import (disabled — awaiting QA migration approval)
            </button>
          </div>
        ) : null}
      </section>

      <section className="rounded border border-[var(--issm-line)] bg-white p-4">
        <h2 className="text-base font-semibold">Capability board</h2>
        <ul className="mt-2 grid gap-2 text-sm md:grid-cols-2">
          <li>Employee master — <StatusChip label="IMPLEMENTED" /> UI / <StatusChip label="DEMO ONLY" /></li>
          <li>Department / designation schema — <StatusChip label="IMPLEMENTED" /> migration prepared</li>
          <li>Biometric device registry — <StatusChip label="IMPLEMENTED" /> migration prepared</li>
          <li>Employee↔eSSL mapping — <StatusChip label="IMPLEMENTED" /> schema + directory column</li>
          <li>CSV import preview — <StatusChip label="IMPLEMENTED" /></li>
          <li>Live eSSL sync — <StatusChip label="NOT CONNECTED" /></li>
          <li>Attendance policy / leave — <StatusChip label="NOT IMPLEMENTED" /></li>
          <li>Payroll engine UI — <StatusChip label="NOT IMPLEMENTED" /> (contracts + tests only)</li>
          <li>PF/ESI/PT/TDS — <StatusChip label="NOT IMPLEMENTED" /></li>
        </ul>
      </section>
    </div>
  );
}
