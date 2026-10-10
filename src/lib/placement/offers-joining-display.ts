import type {
  PlacementJoiningStatus,
  PlacementOfferStatus,
  PlacementOffersJoiningBoardRow,
} from "@/types/placement";

/** Canonical empty/not-applicable status label for Offers & Joining board. */
export const OFFERS_JOINING_EMPTY_STATUS = "—";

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

export function displayOfferStatus(row: PlacementOffersJoiningBoardRow): string {
  if (!row.offer_id) return "Awaiting Offer";
  switch (row.offer_status as PlacementOfferStatus | null) {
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

export function displayAcceptanceStatus(row: PlacementOffersJoiningBoardRow): string {
  if (!row.offer_id) return OFFERS_JOINING_EMPTY_STATUS;
  if (row.offer_status === "ACCEPTED") return "Accepted";
  if (row.offer_status === "DECLINED") return "Declined";
  if (row.offer_status === "PUBLISHED") return "Awaiting decision";
  if (row.offer_status === "EXPIRED") return "Expired";
  if (row.offer_status === "WITHDRAWN") return "Withdrawn";
  return OFFERS_JOINING_EMPTY_STATUS;
}

export function displayJoiningStatus(row: PlacementOffersJoiningBoardRow): string {
  const status = row.joining_status as PlacementJoiningStatus | null;
  if (!status) {
    if (row.offer_status === "ACCEPTED") return "Not started";
    return OFFERS_JOINING_EMPTY_STATUS;
  }
  if (status === "AWAITING_JOINING") return "Awaiting Joining";
  if (status === "JOINED") return "Joined";
  if (status === "NOT_JOINED") return "Not Joined";
  return OFFERS_JOINING_EMPTY_STATUS;
}

export function offersBoardHref(resultId: string) {
  return `/placements/offers?resultId=${encodeURIComponent(resultId)}`;
}
