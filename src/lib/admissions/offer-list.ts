import {
  isAdmissionOfferLogicallyExpired,
  type AdmissionOffer,
  type AdmissionOfferStatus,
} from "@/types/admissions";

/** Same batch size as Confirmed Students, under the typical PostgREST max-rows cap. */
export const OFFER_LIST_BATCH_SIZE = 500;

/** Filter value for offers whose stored awarding_university_id is null. */
export const OFFER_UNIVERSITY_UNSET = "NONE";

export type OfferListFilterRow = Pick<
  AdmissionOffer,
  | "id"
  | "status"
  | "valid_until"
  | "offer_number"
  | "awarding_university_id"
  | "snapshot_awarding_university_name"
  | "snapshot_awarding_university_code"
> & {
  application_number?: string | null;
  applicant_name?: string | null;
  programme_name?: string | null;
  snapshot_applicant_name?: string | null;
  snapshot_application_number?: string | null;
};

/**
 * List display status. Does not persist expiry.
 * Only ISSUED offers past valid_until become EXPIRED.
 */
export function presentOfferForList<T extends Pick<AdmissionOffer, "status" | "valid_until">>(
  offer: T,
  nowMs = Date.now(),
): T {
  if (!isAdmissionOfferLogicallyExpired(offer, nowMs)) return offer;
  return { ...offer, status: "EXPIRED" as AdmissionOfferStatus };
}

export function offerMatchesListFilters(
  offer: OfferListFilterRow,
  filters: {
    status?: AdmissionOfferStatus;
    search?: string | null;
    expiringSoon?: boolean;
  },
  nowMs = Date.now(),
): boolean {
  if (filters.status && offer.status !== filters.status) return false;
  const search = typeof filters.search === "string" ? filters.search.trim() : "";
  if (search) {
    const needle = search.toLowerCase();
    const haystack = [
      offer.offer_number,
      offer.application_number,
      offer.applicant_name,
      offer.programme_name,
      offer.snapshot_applicant_name,
      offer.snapshot_application_number,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  if (filters.expiringSoon) {
    if (offer.status !== "ISSUED" || !offer.valid_until) return false;
    const until = new Date(offer.valid_until).getTime();
    const week = nowMs + 7 * 24 * 60 * 60 * 1000;
    if (!(Number.isFinite(until) && until >= nowMs && until <= week)) return false;
  }
  return true;
}

/**
 * Snapshot name is the historical label. A draft with an id and no snapshot
 * uses the configured master name. A null id is University Not Set.
 * Never uses the live application university.
 */
export function offerAwardingUniversityLabel(
  offer: Pick<
    AdmissionOffer,
    | "awarding_university_id"
    | "snapshot_awarding_university_name"
    | "snapshot_awarding_university_code"
  >,
  universities: ReadonlyArray<{ id: string; name: string }>,
): string {
  const snapshot = offer.snapshot_awarding_university_name?.trim() ?? "";
  if (snapshot) {
    const code = offer.snapshot_awarding_university_code?.trim() ?? "";
    return code ? `${snapshot} (${code})` : snapshot;
  }
  if (!offer.awarding_university_id) return "University Not Set";
  return universities.find((row) => row.id === offer.awarding_university_id)?.name ?? "—";
}
