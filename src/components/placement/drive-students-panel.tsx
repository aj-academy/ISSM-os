"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PlacementStudentFilters } from "@/components/placement/placement-student-filters";
import { CandidatePicker } from "@/components/placement/candidate-picker";
import { DriveAttendanceMark } from "@/components/placement/drive-attendance-mark";
import { PlacementFeedback } from "@/components/placement/placement-ui";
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
  driveRosterSource,
  driveRosterStatus,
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
import { addPlacementDriveParticipantAction } from "@/server/actions/placement";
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

const COLUMNS = ["Student", "Campus", "Specialization", "Source", "Status"] as const;

export function DriveStudentsPanel({
  driveId,
  driveStatus,
  rows,
  attendanceRows = [],
  rounds,
  programmes = {},
  total,
  page,
  pageCount,
  filter,
  search,
  metrics,
  eligibleIds = [],
  manualIds = [],
  loadError,
  dataset = [],
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  driveStatus: PlacementDriveStatus | string;
  rows: PlacementStudentJourneyRow[];
  attendanceRows?: PlacementStudentJourneyRow[];
  rounds: StudentRoundContext[];
  programmes?: Record<string, string>;
  total: number;
  page: number;
  pageCount: number;
  filter: DriveStudentFilter;
  search: string;
  metrics?: { candidates: number; participating: number; present: number; selected: number };
  eligibleIds?: string[];
  manualIds?: string[];
  loadError?: string;
  dataset?: ConsolidatedStudent[];
  basePath?: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [actionNotice, setActionNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [actionPending, setActionPending] = useState(false);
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
  const eligible = useMemo(() => new Set(eligibleIds), [eligibleIds]);
  const manual = useMemo(() => new Set(manualIds), [manualIds]);
  const datasetById = useMemo(() => new Map(dataset.map((student) => [student.studentId, student])), [dataset]);
  const canAdd = driveStatus === "OPEN";
  const canMarkAttendance = driveStatus === "IN_PROGRESS";
  const candidateIds = visibleRows
    .filter((row) => driveRosterStatus(row) === "Candidate")
    .map((row) => row.student_id);

  async function markParticipating(studentIds: string[]) {
    if (studentIds.length === 0 || actionPending) return;
    setActionPending(true);
    setActionNotice(null);
    const body = new FormData();
    body.set("driveId", driveId);
    for (const studentId of studentIds) body.append("studentId", studentId);
    const result = await addPlacementDriveParticipantAction(body);
    setActionPending(false);
    setActionNotice({ ok: result.ok, message: result.message });
    if (result.ok) {
      setPicked([]);
      router.refresh();
    }
  }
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
      <div className="flex flex-wrap justify-end gap-2">
        {candidateIds.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            disabled={actionPending || picked.length === 0}
            onClick={() => markParticipating(picked)}
          >
            Mark Participating
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={!canMarkAttendance}
          onClick={() => setAttendanceOpen(true)}
        >
          Mark Attendance
        </Button>
      </div>
      {actionNotice ? <PlacementFeedback ok={actionNotice.ok} message={actionNotice.message} /> : null}
      {attendanceOpen ? (
        <DriveAttendanceMark
          driveId={driveId}
          rows={attendanceRows}
          onClose={() => setAttendanceOpen(false)}
        />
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
        <p className="text-sm text-[var(--issm-muted)]">No students added to this drive yet.</p>
      ) : null}

      {visibleRows.length > 0 ? (
        <>
          <div className="hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-xs text-[var(--issm-muted)]">
                  <th className="py-2 pr-3 font-medium">
                    <span className="sr-only">Select</span>
                  </th>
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
                  const status = driveRosterStatus(row);
                  const source = driveRosterSource(row.student_id, { eligibleIds: eligible, manualIds: manual }, row.registration);
                  const profile = datasetById.get(row.student_id);
                  const candidate = status === "Candidate";
                  return (
                    <tr key={row.student_id} className="border-b border-[var(--issm-line)]">
                      <td className="py-3 pr-3">
                        {candidate ? (
                          <input
                            type="checkbox"
                            checked={picked.includes(row.student_id)}
                            aria-label={`Select ${row.full_name || "student"}`}
                            className="h-4 w-4"
                            onChange={(event) => {
                              setPicked((current) =>
                                event.target.checked
                                  ? [...current, row.student_id]
                                  : current.filter((id) => id !== row.student_id),
                              );
                            }}
                          />
                        ) : null}
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[var(--issm-navy)]">
                          {row.full_name.trim() || "Name unavailable"}
                        </p>
                        <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
                      </td>
                      <td className="py-3 pr-3">{profile?.campus || "—"}</td>
                      <td className="py-3 pr-3">{profile?.specialization || programmes[row.student_id] || "—"}</td>
                      <td className="py-3 pr-3">{source || "—"}</td>
                      <td className="py-3 pr-3">{status}</td>
                      <td className="py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {candidate ? (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={actionPending}
                              onClick={() => markParticipating([row.student_id])}
                            >
                              Mark Participating
                            </Button>
                          ) : null}
                          {action ? (
                            <PlacementMoreMenu label={`Actions for ${row.full_name || "student"}`}>
                              <Link href={action.href} className="rounded-md px-2 py-2 text-sm hover:bg-[var(--issm-bg)]">
                                {action.label}
                              </Link>
                            </PlacementMoreMenu>
                          ) : null}
                        </div>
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
              const status = driveRosterStatus(row);
              const source = driveRosterSource(row.student_id, { eligibleIds: eligible, manualIds: manual }, row.registration);
              const profile = datasetById.get(row.student_id);
              const candidate = status === "Candidate";
              const fields = [
                ["Campus", profile?.campus || "—"],
                ["Specialization", profile?.specialization || programmes[row.student_id] || "—"],
                ["Source", source || "—"],
                ["Status", status],
              ] as const;
              return (
                <li key={row.student_id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {candidate ? (
                        <input
                          type="checkbox"
                          checked={picked.includes(row.student_id)}
                          aria-label={`Select ${row.full_name || "student"}`}
                          className="mt-1 h-4 w-4"
                          onChange={(event) => {
                            setPicked((current) =>
                              event.target.checked
                                ? [...current, row.student_id]
                                : current.filter((id) => id !== row.student_id),
                            );
                          }}
                        />
                      ) : null}
                      <div>
                        <p className="text-sm font-semibold text-[var(--issm-navy)]">
                          {row.full_name.trim() || "Name unavailable"}
                        </p>
                        <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
                      </div>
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
                  {candidate ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={actionPending}
                      onClick={() => markParticipating([row.student_id])}
                    >
                      Mark Participating
                    </Button>
                  ) : null}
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
