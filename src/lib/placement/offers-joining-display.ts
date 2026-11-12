import type {
  PlacementJoiningStatus,
  PlacementOfferStatus,
  PlacementOffersJoiningBoardRow,
} from "@/types/placement";

/** Canonical empty/not-applicable status label for Offers & Joining board. */
export const OFFERS_JOINING_EMPTY_STATUS = "—";

type OfferStatusFields = {
  offer_id: string | null;
  offer_status: PlacementOfferStatus | null;
};

type JoiningStatusFields = {
  offer_status: PlacementOfferStatus | null;
  joining_status: PlacementJoiningStatus | null;
};

export type OffersJoiningStatusTone = "neutral" | "ok" | "warn" | "danger" | "info";

export function summarizeOffersJoiningBoard(rows: PlacementOffersJoiningBoardRow[]) {
  const actionable = rows.filter((row) => row.is_actionable);
  const issued = actionable.filter(
    (row) =>
      row.offer_status === "PUBLISHED" ||
      row.offer_status === "ACCEPTED" ||
      row.offer_status === "DECLINED" ||
      row.offer_status === "WITHDRAWN" ||
      row.offer_status === "EXPIRED",
  );
  const accepted = actionable.filter((row) => row.offer_status === "ACCEPTED");
  const declined = actionable.filter((row) => row.offer_status === "DECLINED");
  const awaitingOffer = actionable.filter((row) => row.offer_id == null);
  const awaitingJoining = actionable.filter((row) => row.joining_status === "AWAITING_JOINING");
  const joined = actionable.filter((row) => row.joining_status === "JOINED");
  const notJoined = actionable.filter((row) => row.joining_status === "NOT_JOINED");
  return {
    finalCleared: actionable.length,
    awaitingOffer: awaitingOffer.length,
    offersIssued: issued.length,
    offersAccepted: accepted.length,
    offersDeclined: declined.length,
    awaitingJoining: awaitingJoining.length,
    joined: joined.length,
    notJoined: notJoined.length,
    uniqueStudentsCleared: new Set(actionable.map((row) => row.student_id)).size,
    uniqueStudentsWithOffers: new Set(issued.map((row) => row.student_id)).size,
    uniqueStudentsAccepted: new Set(accepted.map((row) => row.student_id)).size,
    uniqueStudentsJoined: new Set(joined.map((row) => row.student_id)).size,
    draftClearedPrep: rows.filter((row) => !row.is_actionable).length,
  };
}

/** Fine-grained offer labels from offer_status — never collapse Draft/Ready into Issued. */
export function displayOfferStatus(row: OfferStatusFields): string {
  if (!row.offer_id) return "Awaiting Offer";
  switch (row.offer_status) {
    case "DRAFT":
      return "Draft";
    case "READY_TO_PUBLISH":
      return "Ready to publish";
    case "PUBLISHED":
      return "Issued";
    case "ACCEPTED":
      return "Accepted";
    case "DECLINED":
      return "Declined";
    case "WITHDRAWN":
      return "Withdrawn";
    case "EXPIRED":
      return "Expired";
    default:
      return OFFERS_JOINING_EMPTY_STATUS;
  }
}

export function displayAcceptanceStatus(row: OfferStatusFields): string {
  if (!row.offer_id) return OFFERS_JOINING_EMPTY_STATUS;
  if (row.offer_status === "ACCEPTED") return "Accepted";
  if (row.offer_status === "DECLINED") return "Declined";
  if (row.offer_status === "PUBLISHED") return "Awaiting decision";
  if (row.offer_status === "EXPIRED") return "Expired";
  if (row.offer_status === "WITHDRAWN") return "Withdrawn";
  return OFFERS_JOINING_EMPTY_STATUS;
}

export function displayJoiningStatus(row: JoiningStatusFields): string {
  const status = row.joining_status;
  if (!status) {
    if (row.offer_status === "ACCEPTED") return "Not started";
    return OFFERS_JOINING_EMPTY_STATUS;
  }
  if (status === "AWAITING_JOINING") return "Awaiting Joining";
  if (status === "JOINED") return "Joined";
  if (status === "NOT_JOINED") return "Not Joined";
  return OFFERS_JOINING_EMPTY_STATUS;
}

export function offerStatusTone(label: string): OffersJoiningStatusTone {
  switch (label) {
    case "Accepted":
    case "Joined":
      return "ok";
    case "Issued":
    case "Awaiting decision":
    case "Awaiting Offer":
    case "Awaiting Joining":
    case "Not started":
    case "Ready to publish":
      return "warn";
    case "Draft":
      return "info";
    case "Declined":
    case "Withdrawn":
    case "Expired":
    case "Not Joined":
      return "danger";
    default:
      return "neutral";
  }
}

export function formatOfferedPackage(value: number | string | null | undefined): string {
  if (value == null || value === "") return OFFERS_JOINING_EMPTY_STATUS;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(numeric);
}

export function formatOffersJoiningDate(value: string | null | undefined): string {
  if (!value) return OFFERS_JOINING_EMPTY_STATUS;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return value;
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(ms)) return value;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(ms));
}

export function displayJoiningDate(row: {
  joining_status: PlacementJoiningStatus | null;
  actual_joining_date: string | null;
  expected_joining_date: string | null;
}): string {
  if (row.joining_status === "JOINED" && row.actual_joining_date) {
    return formatOffersJoiningDate(row.actual_joining_date);
  }
  return formatOffersJoiningDate(row.expected_joining_date);
}

export function offersBoardHref(resultId: string) {
  return `/placements/offers?resultId=${encodeURIComponent(resultId)}`;
}
