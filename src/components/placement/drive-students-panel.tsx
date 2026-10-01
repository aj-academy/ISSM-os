import Link from "next/link";
import { PlacementTablePagination } from "@/components/placement/placement-table";
import {
  DRIVE_STUDENT_FILTER_LABELS,
  DRIVE_STUDENT_FILTERS,
  describeStudentJourney,
  studentNextAction,
  type DriveStudentFilter,
  type StudentRoundContext,
} from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import type { PlacementDriveStatus } from "@/types/placement";

function studentsHref(
  driveId: string,
  basePath: string,
  input: { filter: DriveStudentFilter; q: string; page: number; registrationDetail: boolean },
) {
  const params = new URLSearchParams();
  if (input.filter !== "ALL") params.set("studentsFilter", input.filter);
  if (input.q) params.set("studentsQ", input.q);
  if (input.page > 1) params.set("studentsPage", String(input.page));
  if (input.registrationDetail) params.set("registrationDetail", "1");
  const query = params.toString();
  return `${basePath}/${driveId}/registrations${query ? `?${query}` : ""}`;
}

export function DriveStudentsPanel({
  driveId,
  driveStatus,
  rows,
  rounds,
  total,
  page,
  pageCount,
  filter,
  search,
  registrationDetail = false,
  loadError,
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  driveStatus: PlacementDriveStatus | string;
  rows: PlacementStudentJourneyRow[];
  rounds: StudentRoundContext[];
  total: number;
  page: number;
  pageCount: number;
  filter: DriveStudentFilter;
  search: string;
  registrationDetail?: boolean;
  loadError?: string;
  basePath?: string;
}) {
  const roundByStudent = new Map(rounds.map((round) => [round.studentId, round]));
  const hrefFor = (
    next: Partial<{ filter: DriveStudentFilter; q: string; page: number; registrationDetail: boolean }>,
  ) =>
    studentsHref(driveId, basePath, {
      filter: next.filter ?? filter,
      q: next.q ?? search,
      page: next.page ?? 1,
      registrationDetail: next.registrationDetail ?? registrationDetail,
    });

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-base font-semibold text-[var(--issm-navy)]">Students</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={hrefFor({ registrationDetail: !registrationDetail, page: 1 })}
            className="inline-flex min-h-10 items-center text-sm text-[var(--issm-muted)] underline-offset-2 hover:text-[var(--issm-navy)] hover:underline"
          >
            {registrationDetail ? "Hide registration details" : "Registration details"}
          </Link>
          <form action={`${basePath}/${driveId}/registrations`} className="flex gap-2">
            {filter !== "ALL" ? <input type="hidden" name="studentsFilter" value={filter} /> : null}
            {registrationDetail ? <input type="hidden" name="registrationDetail" value="1" /> : null}
            <label className="sr-only" htmlFor="students-search">
              Search students
            </label>
            <input
              id="students-search"
              name="studentsQ"
              defaultValue={search}
              placeholder="Name or register no."
              className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm sm:w-56"
            />
            <button
              type="submit"
              className="inline-flex h-10 items-center rounded-md border border-input px-3 text-sm font-medium text-[var(--issm-navy)]"
            >
              Search
            </button>
          </form>
        </div>
      </div>

      <ul className="flex flex-wrap gap-1">
        {DRIVE_STUDENT_FILTERS.map((item) => {
          const active = item === filter;
          return (
            <li key={item}>
              <Link
                href={hrefFor({ filter: item, page: 1 })}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "inline-flex min-h-10 items-center rounded-md bg-[var(--issm-bg)] px-3 text-sm font-medium text-[var(--issm-navy)]"
                    : "inline-flex min-h-10 items-center rounded-md px-3 text-sm text-[var(--issm-muted)]"
                }
              >
                {DRIVE_STUDENT_FILTER_LABELS[item]}
              </Link>
            </li>
          );
        })}
      </ul>

      {loadError ? <p className="text-sm text-[var(--issm-muted)]">{loadError}</p> : null}

      {!loadError && rows.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">
          {search || filter !== "ALL" ? "No students match this view." : "No students on this drive yet."}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <ul className="divide-y divide-[var(--issm-line)] border-y border-[var(--issm-line)]">
          {rows.map((row) => {
            const round = roundByStudent.get(row.student_id) ?? null;
            const journey = describeStudentJourney(row, round);
            const action = studentNextAction(row, { driveId, driveStatus, round, basePath });
            const name = row.full_name.trim() || "Name unavailable";
            return (
              <li
                key={row.student_id}
                className="grid gap-3 py-3 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] lg:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--issm-navy)]">{name}</p>
                  <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-sm leading-6 text-[var(--issm-navy)]">
                    {journey.steps.map((step, index) => (
                      <span key={`${row.student_id}-${index}`}>
                        {index > 0 ? " → " : null}
                        <span className={step === journey.current ? "font-semibold" : undefined}>
                          {step}
                        </span>
                      </span>
                    ))}
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">Now: {journey.current}</p>
                </div>
                <div>
                  {action ? (
                    <Link
                      href={action.href}
                      className="inline-flex min-h-10 items-center text-sm font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
                    >
                      {action.label}
                    </Link>
                  ) : (
                    <span className="text-sm text-[var(--issm-muted)]">No action</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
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
