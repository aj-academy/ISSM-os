import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";

/** Staff filters that existing journey fields can answer without a new table. */
export const DRIVE_STUDENT_FILTERS = [
  "ALL",
  "ELIGIBLE",
  "REGISTERED",
  "PRESENT",
  "IN_HIRING",
  "SELECTED",
  "OFFER_ISSUED",
  "ACCEPTED",
  "JOINED",
] as const;

export type DriveStudentFilter = (typeof DRIVE_STUDENT_FILTERS)[number];

export const DRIVE_STUDENT_FILTER_LABELS: Record<DriveStudentFilter, string> = {
  ALL: "All",
  ELIGIBLE: "Eligible",
  REGISTERED: "Registered",
  PRESENT: "Present",
  IN_HIRING: "In hiring process",
  SELECTED: "Selected",
  OFFER_ISSUED: "Offer issued",
  ACCEPTED: "Accepted",
  JOINED: "Joined",
};

export const DRIVE_STUDENT_PAGE_SIZE = 20;

/** Offers issued stays published_at, matching placement reports. */
export function journeyOfferIssued(row: PlacementStudentJourneyRow) {
  return row.offers.some((offer) => offer.published_at != null);
}

export function matchesDriveStudentFilter(
  row: PlacementStudentJourneyRow,
  filter: DriveStudentFilter,
) {
  switch (filter) {
    case "ALL":
      return true;
    case "ELIGIBLE":
      return row.eligibility === "ELIGIBLE";
    case "REGISTERED":
      return row.registration === "REGISTERED";
    case "PRESENT":
      return row.attendance === "PRESENT";
    case "IN_HIRING":
      return (
        row.final_selection === "NONE" &&
        (row.selection_summary != null || row.assessment !== "NO_ASSESSMENT")
      );
    case "SELECTED":
      return row.final_selection === "SELECTED";
    case "OFFER_ISSUED":
      return journeyOfferIssued(row);
    case "ACCEPTED":
      return row.offers.some((offer) => offer.status === "ACCEPTED");
    case "JOINED":
      return row.offers.some((offer) => offer.joining?.status === "JOINED");
    default:
      return true;
  }
}

export function parseDriveStudentFilter(value: unknown): DriveStudentFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (
    typeof raw === "string" &&
    (DRIVE_STUDENT_FILTERS as readonly string[]).includes(raw)
  ) {
    return raw as DriveStudentFilter;
  }
  return "ALL";
}

export function paginateDriveStudents<T>(rows: T[], page: number, pageSize = DRIVE_STUDENT_PAGE_SIZE) {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(safePage, pageCount);
  const start = (current - 1) * pageSize;
  return {
    items: rows.slice(start, start + pageSize),
    total: rows.length,
    page: current,
    pageCount,
  };
}
