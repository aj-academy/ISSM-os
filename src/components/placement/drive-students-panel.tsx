"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PlacementStudentFilters } from "@/components/placement/placement-student-filters";
import { CandidatePicker } from "@/components/placement/candidate-picker";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import {
  PLACEMENT_FILTER_SELECT,
  PlacementTablePagination,
} from "@/components/placement/placement-table";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DRIVE_STUDENT_FILTER_LABELS,
  DRIVE_STUDENT_FILTERS,
  rosterAttendance,
  rosterFinalResult,
  rosterOfferJoining,
  rosterOutcome,
  rosterParticipation,
  studentNextAction,
  type DriveStudentFilter,
  type StudentRoundContext,
} from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import {
  emptyQualificationFilter,
  matchesQualificationFilter,
  qualificationFilterIsActive,
  type ConsolidatedStudent,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";
import type { PlacementDriveStatus } from "@/types/placement";

function studentsHref(
  driveId: string,
  basePath: string,
  input: { filter: DriveStudentFilter; q: string; page: number },
) {
  const params = new URLSearchParams();
  if (input.filter !== "ALL") params.set("studentsFilter", input.filter);
  if (input.q) params.set("studentsQ", input.q);
  if (input.page > 1) params.set("studentsPage", String(input.page));
  const query = params.toString();
  return `${basePath}/${driveId}/registrations${query ? `?${query}` : ""}`;
}

const COLUMNS = [
  "Student",
  "Programme",
  "Participation",
  "Attendance",
  "Current Round",
  "Outcome",
  "Final Result",
  "Offer / Joining",
] as const;

export function DriveStudentsPanel({
  driveId,
  driveStatus,
  rows,
  rounds,
  programmes = {},
  total,
  page,
  pageCount,
  filter,
  search,
  metrics,
  loadError,
  dataset = [],
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  driveStatus: PlacementDriveStatus | string;
  rows: PlacementStudentJourneyRow[];
  rounds: StudentRoundContext[];
  programmes?: Record<string, string>;
  total: number;
  page: number;
  pageCount: number;
  filter: DriveStudentFilter;
  search: string;
  metrics?: { candidates: number; participating: number; present: number; selected: number };
  loadError?: string;
  dataset?: ConsolidatedStudent[];
  basePath?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [qualificationFilter, setQualificationFilter] = useState<QualificationFilter>(emptyQualificationFilter());
  const visibleRows = useMemo(() => {
    if (!qualificationFilterIsActive(qualificationFilter)) return rows;
    const allowed = new Set(
      dataset
        .filter((student) => matchesQualificationFilter(student, qualificationFilter))
        .map((student) => student.studentId),
    );
    return rows.filter((row) => allowed.has(row.student_id));
  }, [dataset, qualificationFilter, rows]);
  const roundByStudent = new Map(rounds.map((round) => [round.studentId, round]));
  const canAdd = driveStatus === "OPEN";
  const hrefFor = (next: Partial<{ filter: DriveStudentFilter; q: string; page: number }>) =>
    studentsHref(driveId, basePath, {
      filter: next.filter ?? filter,
      q: next.q ?? search,
      page: next.page ?? 1,
    });

  return (
    <section className="space-y-3">
      {canAdd ? (
        <div className="flex justify-end">
          <Button type="button" onClick={() => setAdding((current) => !current)}>
            <Plus className="h-4 w-4" aria-hidden />
            Add Students
          </Button>
        </div>
      ) : null}
      {metrics ? (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Candidates", metrics.candidates],
            ["Participating", metrics.participating],
            ["Present", metrics.present],
            ["Selected", metrics.selected],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <dd className="text-2xl font-semibold text-[var(--issm-navy)]">{value}</dd>
              <dt className="text-xs text-[var(--issm-muted)]">{label}</dt>
            </div>
          ))}
        </dl>
      ) : null}
      {adding ? <CandidatePicker driveId={driveId} mode="participant" /> : null}
      <PlacementStudentFilters value={qualificationFilter} onChange={setQualificationFilter} />
      <p className="text-xs text-[var(--issm-muted)]">
        Applicant filters do not mark a student eligible.
      </p>
      <form action={`${basePath}/${driveId}/registrations`} className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="students-search">
          Search students
        </label>
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
            aria-hidden
          />
          <input
            id="students-search"
            name="studentsQ"
            defaultValue={search}
            placeholder="Search students..."
            className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm"
          />
        </div>
        <label className="sr-only" htmlFor="students-status">
          Status
        </label>
        <select
          id="students-status"
          name="studentsFilter"
          defaultValue={filter}
          className={`${PLACEMENT_FILTER_SELECT} w-full sm:w-48`}
        >
          {DRIVE_STUDENT_FILTERS.map((item) => (
            <option key={item} value={item}>
              {DRIVE_STUDENT_FILTER_LABELS[item]}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="inline-flex h-10 items-center rounded-md border border-input px-3 text-sm font-medium text-[var(--issm-navy)]"
        >
          Search
        </button>
      </form>

      {loadError ? <p className="text-sm text-[var(--issm-muted)]">{loadError}</p> : null}

      {!loadError && visibleRows.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">No students participating yet.</p>
      ) : null}

      {visibleRows.length > 0 ? (
        <>
          <div className="hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-xs text-[var(--issm-muted)]">
                  {COLUMNS.map((column) => (
                    <th key={column} className="py-2 pr-3 font-medium">
                      {column}
                    </th>
                  ))}
                  <th className="py-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const round = roundByStudent.get(row.student_id) ?? null;
                  const action = studentNextAction(row, { driveId, driveStatus, round, basePath });
                  return (
                    <tr key={row.student_id} className="border-b border-[var(--issm-line)]">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[var(--issm-navy)]">
                          {row.full_name.trim() || "Name unavailable"}
                        </p>
                        <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
                      </td>
                      <td className="py-3 pr-3">{programmes[row.student_id] || "—"}</td>
                      <td className="py-3 pr-3">{rosterParticipation(row)}</td>
                      <td className="py-3 pr-3">{rosterAttendance(row)}</td>
                      <td className="py-3 pr-3">{round?.stageName || "—"}</td>
                      <td className="py-3 pr-3">{rosterOutcome(round)}</td>
                      <td className="py-3 pr-3">{rosterFinalResult(row)}</td>
                      <td className="py-3 pr-3">{rosterOfferJoining(row)}</td>
                      <td className="py-3 text-right">
                        {action ? (
                          <PlacementMoreMenu label={`Actions for ${row.full_name || "student"}`}>
                            <Link href={action.href} className="rounded-md px-2 py-2 text-sm hover:bg-[var(--issm-bg)]">
                              {action.label}
                            </Link>
                          </PlacementMoreMenu>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-[var(--issm-line)] border-y border-[var(--issm-line)] lg:hidden">
            {visibleRows.map((row) => {
              const round = roundByStudent.get(row.student_id) ?? null;
              const action = studentNextAction(row, { driveId, driveStatus, round, basePath });
              const fields = [
                ["Programme", programmes[row.student_id] || "—"],
                ["Participation", rosterParticipation(row)],
                ["Attendance", rosterAttendance(row)],
                ["Current Round", round?.stageName || "—"],
                ["Outcome", rosterOutcome(round)],
                ["Final Result", rosterFinalResult(row)],
                ["Offer / Joining", rosterOfferJoining(row)],
              ] as const;
              return (
                <li key={row.student_id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[var(--issm-navy)]">
                        {row.full_name.trim() || "Name unavailable"}
                      </p>
                      <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
                    </div>
                    {action ? (
                      <PlacementMoreMenu label={`Actions for ${row.full_name || "student"}`}>
                        <Link href={action.href} className="rounded-md px-2 py-2 text-sm hover:bg-[var(--issm-bg)]">
                          {action.label}
                        </Link>
                      </PlacementMoreMenu>
                    ) : null}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    {fields.map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-[var(--issm-muted)]">{label}</dt>
                        <dd className="text-[var(--issm-navy)]">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      <PlacementTablePagination
        total={total}
        page={page}
        pageCount={pageCount}
        prevHref={hrefFor({ page: Math.max(1, page - 1) })}
        nextHref={hrefFor({ page: page + 1 })}
      />
    </section>
  );
}
