/**
 * Operational Selected Students queue classification.
 * SELECTED ≠ CONFIRMED. Reuses existing offer/confirmation semantics.
 * Does not invent selection or confirmation lifecycles.
 */

import {
  deriveBusinessJourney,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";
import type { AdmissionOfferStatus } from "@/types/admissions";

/** Active vs historical register scope. */
export const SELECTED_STUDENT_SCOPES = ["ACTIVE", "HISTORY"] as const;
export type SelectedStudentScope = (typeof SELECTED_STUDENT_SCOPES)[number];

export const SELECTED_STUDENT_SCOPE_LABELS: Record<SelectedStudentScope, string> = {
  ACTIVE: "Selected, Not Confirmed",
  HISTORY: "Selected History",
};

/**
 * Non-overlapping offer buckets for active Selected students.
 * OFFER_OPEN = DRAFT or ISSUED (authoritative open offer work).
 */
export const SELECTED_OFFER_BUCKETS = [
  "AWAITING_OFFER",
  "OFFER_OPEN",
  "OFFER_ACCEPTED",
] as const;
export type SelectedOfferBucket = (typeof SELECTED_OFFER_BUCKETS)[number];

export const SELECTED_OFFER_BUCKET_LABELS: Record<SelectedOfferBucket, string> = {
  AWAITING_OFFER: "Awaiting Offer",
  OFFER_OPEN: "Offer Issued",
  OFFER_ACCEPTED: "Offer Accepted",
};

/** Special filter value: applications with no awarding_university_id. */
export const SELECTED_UNIVERSITY_UNSET = "NONE";

export type AuthoritativeOfferResolution = {
  offerId: string | null;
  offerNumber: string | null;
  offerStatus: AdmissionOfferStatus | null;
  bucket: SelectedOfferBucket;
};

/**
 * Resolve one authoritative offer for an application.
 * Matches existing panel rules: ACCEPTED > ISSUED > DRAFT > none.
 * Callers must pass logically-expired ISSUED offers as EXPIRED first.
 */
export function resolveAuthoritativeOffer(
  offers: Array<{
    id: string;
    offer_number: string;
    status: AdmissionOfferStatus;
  }>,
): AuthoritativeOfferResolution {
  const accepted = offers.find((offer) => offer.status === "ACCEPTED");
  if (accepted) {
    return {
      offerId: accepted.id,
      offerNumber: accepted.offer_number,
      offerStatus: "ACCEPTED",
      bucket: "OFFER_ACCEPTED",
    };
  }
  const issued = offers.find((offer) => offer.status === "ISSUED");
  if (issued) {
    return {
      offerId: issued.id,
      offerNumber: issued.offer_number,
      offerStatus: "ISSUED",
      bucket: "OFFER_OPEN",
    };
  }
  const draft = offers.find((offer) => offer.status === "DRAFT");
  if (draft) {
    return {
      offerId: draft.id,
      offerNumber: draft.offer_number,
      offerStatus: "DRAFT",
      bucket: "OFFER_OPEN",
    };
  }
  return {
    offerId: null,
    offerNumber: null,
    offerStatus: null,
    bucket: "AWAITING_OFFER",
  };
}

/**
 * Classify a SELECTED application into ACTIVE (not confirmed) or HISTORY.
 * Returns null when the decision is not SELECTED or the application is DRAFT.
 */
export function classifySelectedStudentScope(input: {
  selectionDecision: string | null;
  applicationStatus: string;
  confirmationStatus: string | null;
  handoverStatus: string | null;
}): SelectedStudentScope | null {
  if (input.selectionDecision !== "SELECTED") return null;
  if (input.applicationStatus === "DRAFT") return null;

  if (input.applicationStatus === "CANCELLED") return "HISTORY";
  if (input.confirmationStatus === "CONFIRMED") return "HISTORY";
  if (input.handoverStatus === "COMPLETED") return "HISTORY";

  return "ACTIVE";
}

export function selectedStudentNextAction(input: {
  scope: SelectedStudentScope;
  offerBucket: SelectedOfferBucket;
  snapshot: BusinessJourneySnapshot;
}): string {
  if (input.scope === "HISTORY") {
    if (input.snapshot.handoverStatus === "COMPLETED") return "Handed over";
    if (input.snapshot.confirmationStatus === "CONFIRMED") return "Admission confirmed";
    if (input.snapshot.applicationStatus === "CANCELLED") return "Application cancelled";
    return "Historical selection";
  }

  if (input.offerBucket === "OFFER_ACCEPTED") {
    return "Confirm admission";
  }
  if (input.offerBucket === "OFFER_OPEN") {
    return input.snapshot.offerStatus === "DRAFT"
      ? "Issue formal offer"
      : "Secure offer acceptance";
  }
  if (input.offerBucket === "AWAITING_OFFER") {
    return "Progress formal offer";
  }

  const journey = deriveBusinessJourney(input.snapshot);
  return journey.nextAction.label;
}

export function selectedStudentConfirmationLabel(input: {
  confirmationStatus: string | null;
  handoverStatus: string | null;
}): string {
  if (input.handoverStatus === "COMPLETED") return "Handed over";
  if (input.confirmationStatus === "CONFIRMED") return "Confirmed";
  if (input.confirmationStatus === "CANCELLED") return "Confirmation cancelled";
  // Do not claim confirmation readiness here — that requires the
  // authoritative confirmation gate on the application detail panel.
  return "Not confirmed";
}
