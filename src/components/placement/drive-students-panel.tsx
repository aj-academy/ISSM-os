import Link from "next/link";
import { PlacementTablePagination } from "@/components/placement/placement-table";
import {
  DRIVE_STUDENT_FILTER_LABELS,
  DRIVE_STUDENT_FILTERS,
  type DriveStudentFilter,
} from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import {
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_OFFER_STATUS_LABELS,
  PLACEMENT_SELECTION_DECISION_LABELS,
  type PlacementJoiningStatus,
  type PlacementOfferStatus,
  type PlacementSelectionDecisionValue,
} from "@/types/placement";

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

function offerLabel(row: PlacementStudentJourneyRow) {
  const issued = row.offers.find((offer) => offer.published_at != null);
  if (issued) {
    return PLACEMENT_OFFER_STATUS_LABELS[issued.status as PlacementOfferStatus] ?? issued.status;
  }
  if (row.offers.length > 0) return "In preparation";
  return "No offer yet";
}

function joiningLabel(row: PlacementStudentJourneyRow) {
  const joining = row.offers.find((offer) => offer.joining)?.joining;
  if (!joining) return "—";
  return (
    PLACEMENT_JOINING_STATUS_LABELS[joining.status as PlacementJoiningStatus] ?? joining.status
  );
}

function roundLabel(row: PlacementStudentJourneyRow) {
  if (!row.selection_summary) return "—";
  return (
    PLACEMENT_SELECTION_DECISION_LABELS[row.selection_summary as PlacementSelectionDecisionValue] ??
    row.selection_summary
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-[var(--issm-muted)]">{label}</p>
      <p className="text-sm text-[var(--issm-navy)]">{value}</p>
    </div>
  );
}

export function DriveStudentsPanel({
  driveId,
  rows,
  total,
  page,
  pageCount,
  filter,
  search,
  loadError,
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  rows: PlacementStudentJourneyRow[];
  total: number;
  page: number;
  pageCount: number;
  filter: DriveStudentFilter;
  search: string;
  loadError?: string;
  basePath?: string;
}) {
  const hrefFor = (next: Partial<{ filter: DriveStudentFilter; q: string; page: number }>) =>
    studentsHref(driveId, basePath, {
      filter: next.filter ?? filter,
      q: next.q ?? search,
      page: next.page ?? 1,
    });

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-base font-semibold text-[var(--issm-navy)]">Students</h3>
        <form action={`${basePath}/${driveId}/registrations`} className="flex gap-2">
          {filter !== "ALL" ? <input type="hidden" name="studentsFilter" value={filter} /> : null}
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
          {rows.map((row) => (
            <li key={row.student_id} className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2 lg:col-span-4">
                <p className="text-sm font-semibold text-[var(--issm-navy)]">
                  {row.full_name || "Student"}
                </p>
                <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
              </div>
              <Cell
                label="Eligibility"
                value={
                  row.eligibility === "ELIGIBLE"
                    ? "Eligible"
                    : row.eligibility === "NOT_ELIGIBLE"
                      ? "Not eligible"
                      : "Not evaluated"
                }
              />
              <Cell
                label="Registration"
                value={
                  row.registration === "REGISTERED"
                    ? "Registered"
                    : row.registration === "NOT_INTERESTED"
                      ? "Not interested"
                      : "Not registered"
                }
              />
              <Cell
                label="Attendance"
                value={
                  row.attendance === "PRESENT"
                    ? "Present"
                    : row.attendance === "ABSENT"
                      ? "Absent"
                      : "Not marked"
                }
              />
              <Cell label="Latest round" value={roundLabel(row)} />
              <Cell
                label="Final result"
                value={
                  row.final_selection === "NONE"
                    ? "Pending"
                    : row.final_selection === "SELECTED"
                      ? "Selected"
                      : row.final_selection === "NOT_SELECTED"
                        ? "Not selected"
                        : row.final_selection === "WAITLISTED"
                          ? "Waitlisted"
                          : "Withdrawn"
                }
              />
              <Cell label="Offer" value={offerLabel(row)} />
              <Cell label="Joining" value={joiningLabel(row)} />
            </li>
          ))}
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
