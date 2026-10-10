"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";
import { PLACEMENTS_OFFERS } from "@/lib/placement/paths";
import type { PlacementOverallPlacedRow } from "@/server/services/placement/dashboard-summary";
import { cn } from "@/lib/utils";

const PALETTE = {
  red: "#E31E24",
  blue: "#173B67",
  navy: "#102A43",
  white: "#FFFFFF",
  page: "#F6F8FB",
  border: "#E5E7EB",
  muted: "#64748B",
  green: "#15803D",
  amber: "#D97706",
} as const;

const paletteStyle = {
  "--placed-red": PALETTE.red,
  "--placed-blue": PALETTE.blue,
  "--placed-navy": PALETTE.navy,
  "--placed-white": PALETTE.white,
  "--placed-page": PALETTE.page,
  "--placed-border": PALETTE.border,
  "--placed-muted": PALETTE.muted,
} as CSSProperties;

const PAGE_SIZE = 50;

function StatPill({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 rounded-[14px] border px-4 py-3",
        accent
          ? "border-[var(--placed-red)]/20 bg-[#FDEBEC]"
          : "border-[var(--placed-border)] bg-[var(--placed-white)]",
      )}
    >
      <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--placed-muted)]">
        {label}
      </span>
      <span
        className={cn(
          "text-2xl font-semibold tabular-nums",
          accent ? "text-[var(--placed-red)]" : "text-[var(--placed-blue)]",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function joiningLabel(status: string | null): string {
  if (!status) return "—";
  if (status === "AWAITING_JOINING") return "Awaiting Joining";
  if (status === "JOINED") return "Joined";
  if (status === "NOT_JOINED") return "Not Joined";
  return status;
}

function buildCsv(rows: PlacementOverallPlacedRow[]): string {
  const headers = [
    "Student Name",
    "Register Number",
    "Department",
    "Company",
    "Drive",
    "Offer Letter Received",
    "Acceptance Status",
    "Joining Status",
  ];
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const dataRows = rows.map((r) =>
    [
      escape(r.studentName),
      escape(r.registerNumber),
      escape(r.department ?? ""),
      escape(r.companyName),
      escape(r.driveTitle),
      r.offerLetterReceived ? "Yes" : "No",
      "ACCEPTED",
      joiningLabel(r.joiningStatus),
    ].join(","),
  );
  return [headers.join(","), ...dataRows].join("\n");
}

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function viewHref(row: PlacementOverallPlacedRow): string {
  const params = new URLSearchParams();
  if (row.companyId) params.set("companyId", row.companyId);
  if (row.driveId) params.set("driveId", row.driveId);
  const qs = params.toString();
  return qs ? `${PLACEMENTS_OFFERS}?${qs}` : PLACEMENTS_OFFERS;
}

export function PlacementOverallPlacedSection({
  placedRows,
  uniqueStudentsPlaced,
  totalAcceptedOffers,
  studentsJoined,
}: {
  placedRows: PlacementOverallPlacedRow[];
  uniqueStudentsPlaced: number;
  totalAcceptedOffers: number;
  studentsJoined: number;
}) {
  const [companyQuery, setCompanyQuery] = useState("");
  const [driveQuery, setDriveQuery] = useState("");
  const [deptQuery, setDeptQuery] = useState("");
  const [joiningFilter, setJoiningFilter] = useState<string>("ALL");
  const [studentSearch, setStudentSearch] = useState("");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const companyQ = companyQuery.trim().toLowerCase();
    const driveQ = driveQuery.trim().toLowerCase();
    const deptQ = deptQuery.trim().toLowerCase();
    const studentQ = studentSearch.trim().toLowerCase();

    return placedRows.filter((row) => {
      if (companyQ && !row.companyName.toLowerCase().includes(companyQ)) return false;
      if (driveQ && !row.driveTitle.toLowerCase().includes(driveQ)) return false;
      if (deptQ && !(row.department ?? "").toLowerCase().includes(deptQ)) return false;
      if (joiningFilter !== "ALL" && row.joiningStatus !== joiningFilter) return false;
      if (studentQ) {
        const nameMatch = row.studentName.toLowerCase().includes(studentQ);
        const regMatch = row.registerNumber.toLowerCase().includes(studentQ);
        if (!nameMatch && !regMatch) return false;
      }
      return true;
    });
  }, [placedRows, companyQuery, driveQuery, deptQuery, joiningFilter, studentSearch]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function resetFilters() {
    setCompanyQuery("");
    setDriveQuery("");
    setDeptQuery("");
    setJoiningFilter("ALL");
    setStudentSearch("");
    setPage(1);
  }

  const hasFilters =
    companyQuery.trim() ||
    driveQuery.trim() ||
    deptQuery.trim() ||
    joiningFilter !== "ALL" ||
    studentSearch.trim();

  return (
    <section
      className="rounded-[16px] border border-[var(--placed-border)] bg-[var(--placed-white)] px-4 py-4 shadow-[0_4px_16px_rgba(16,42,67,0.04)] sm:px-5"
      style={paletteStyle}
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-[var(--placed-blue)]">
            Overall Placed Students
          </h3>
          <p className="mt-0.5 text-xs text-[var(--placed-muted)]">
            Students with accepted offers. Declined and cleared-only students are excluded.
            Multiple offers per student are shown as separate rows.
          </p>
        </div>
        <button
          type="button"
          onClick={() => downloadCsv(buildCsv(filtered), "placed-students.csv")}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--placed-border)] bg-[var(--placed-page)] px-4 text-xs font-semibold text-[var(--placed-navy)] transition hover:border-[var(--placed-blue)]"
          aria-label="Export placed students to CSV"
        >
          Export CSV
        </button>
      </div>

      {/* Metrics strip: Unique Placed Students | Total Accepted Offers | Joined Students */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatPill label="Unique Placed Students" value={uniqueStudentsPlaced} accent />
        <StatPill label="Total Accepted Offers" value={totalAcceptedOffers} />
        <StatPill label="Joined Students" value={studentsJoined} />
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="placed-student-search">
          Search student
        </label>
        <input
          id="placed-student-search"
          value={studentSearch}
          onChange={(e) => {
            setStudentSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Student name or reg. number"
          className="h-9 min-w-[180px] flex-1 rounded-[10px] border border-[var(--placed-border)] bg-[var(--placed-page)] px-3 text-sm text-[var(--placed-navy)] outline-none focus:border-[var(--placed-blue)]"
        />
        <label className="sr-only" htmlFor="placed-company-search">
          Company
        </label>
        <input
          id="placed-company-search"
          value={companyQuery}
          onChange={(e) => {
            setCompanyQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Company"
          className="h-9 w-36 rounded-[10px] border border-[var(--placed-border)] bg-[var(--placed-page)] px-3 text-sm text-[var(--placed-navy)] outline-none focus:border-[var(--placed-blue)]"
        />
        <label className="sr-only" htmlFor="placed-drive-search">
          Drive / Role
        </label>
        <input
          id="placed-drive-search"
          value={driveQuery}
          onChange={(e) => {
            setDriveQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Drive / Role"
          className="h-9 w-36 rounded-[10px] border border-[var(--placed-border)] bg-[var(--placed-page)] px-3 text-sm text-[var(--placed-navy)] outline-none focus:border-[var(--placed-blue)]"
        />
        <label className="sr-only" htmlFor="placed-dept-search">
          Department
        </label>
        <input
          id="placed-dept-search"
          value={deptQuery}
          onChange={(e) => {
            setDeptQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Department"
          className="h-9 w-36 rounded-[10px] border border-[var(--placed-border)] bg-[var(--placed-page)] px-3 text-sm text-[var(--placed-navy)] outline-none focus:border-[var(--placed-blue)]"
        />
        <label className="sr-only" htmlFor="placed-joining-filter">
          Joining Status
        </label>
        <select
          id="placed-joining-filter"
          value={joiningFilter}
          onChange={(e) => {
            setJoiningFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-[10px] border border-[var(--placed-border)] bg-[var(--placed-page)] px-3 text-sm text-[var(--placed-navy)] outline-none focus:border-[var(--placed-blue)]"
        >
          <option value="ALL">All Joining</option>
          <option value="AWAITING_JOINING">Awaiting Joining</option>
          <option value="JOINED">Joined</option>
          <option value="NOT_JOINED">Not Joined</option>
        </select>
        {hasFilters ? (
          <button
            type="button"
            onClick={resetFilters}
            className="h-9 rounded-[10px] border border-[var(--placed-border)] bg-[var(--placed-page)] px-3 text-sm font-medium text-[var(--placed-muted)] transition hover:border-[var(--placed-blue)]"
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="min-w-[900px] w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--placed-border)] text-[11px] uppercase tracking-[0.04em] text-[var(--placed-muted)]">
              <th className="px-2 py-2 font-medium">Student Name</th>
              <th className="px-2 py-2 font-medium">Register Number</th>
              <th className="px-2 py-2 font-medium">Department</th>
              <th className="px-2 py-2 font-medium">Company</th>
              <th className="px-2 py-2 font-medium">Drive</th>
              <th className="px-2 py-2 font-medium">Offer Letter</th>
              <th className="px-2 py-2 font-medium">Acceptance</th>
              <th className="px-2 py-2 font-medium">Joining Status</th>
              <th className="px-2 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-2 py-8 text-center text-sm text-[var(--placed-muted)]">
                  {placedRows.length === 0
                    ? "No students with accepted offers yet."
                    : "No results match the current filters."}
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr
                  key={row.offerId}
                  className="border-b border-[var(--placed-border)] last:border-b-0"
                >
                  <td className="px-2 py-2.5 font-medium text-[var(--placed-navy)]">
                    {row.studentName}
                  </td>
                  <td className="px-2 py-2.5 tabular-nums text-[var(--placed-muted)]">
                    {row.registerNumber}
                  </td>
                  <td className="px-2 py-2.5 text-[var(--placed-navy)]">
                    {row.department ?? "—"}
                  </td>
                  <td className="px-2 py-2.5 text-[var(--placed-navy)]">{row.companyName}</td>
                  <td className="px-2 py-2.5 text-[var(--placed-navy)]">{row.driveTitle}</td>
                  <td className="px-2 py-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        row.offerLetterReceived
                          ? "bg-green-100 text-green-700"
                          : "bg-[var(--placed-page)] text-[var(--placed-muted)]",
                      )}
                    >
                      {row.offerLetterReceived ? "Received" : "Pending"}
                    </span>
                  </td>
                  <td className="px-2 py-2.5">
                    <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700">
                      Accepted
                    </span>
                  </td>
                  <td className="px-2 py-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        row.joiningStatus === "JOINED"
                          ? "bg-green-100 text-green-700"
                          : row.joiningStatus === "NOT_JOINED"
                            ? "bg-red-100 text-red-700"
                            : row.joiningStatus === "AWAITING_JOINING"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-[var(--placed-page)] text-[var(--placed-muted)]",
                      )}
                    >
                      {joiningLabel(row.joiningStatus)}
                    </span>
                  </td>
                  <td className="px-2 py-2.5">
                    <Link
                      href={viewHref(row)}
                      className="text-xs font-semibold text-[var(--placed-red)] hover:underline"
                    >
                      View
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 ? (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-[var(--placed-muted)]">
          <span>
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              disabled={safePage === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-7 rounded-md border border-[var(--placed-border)] px-2 text-xs font-medium disabled:opacity-40"
            >
              ‹ Prev
            </button>
            <button
              type="button"
              disabled={safePage === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-7 rounded-md border border-[var(--placed-border)] px-2 text-xs font-medium disabled:opacity-40"
            >
              Next ›
            </button>
          </div>
        </div>
      ) : null}

      {/* Grain note */}
      {placedRows.length > 0 ? (
        <p className="mt-3 text-[11px] text-[var(--placed-muted)]">
          Table shows one row per accepted offer. A student with multiple accepted offers appears
          more than once. Unique Placed Students counts distinct students.
        </p>
      ) : null}
    </section>
  );
}
