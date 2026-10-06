import "server-only";

import {
  businessRoundPresentation,
  type BusinessJourneySnapshot,
  type CounsellorDiscussionStatus,
  type FeeDiscussionStatus,
} from "@/lib/admissions/business-journey";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AdmissionApplicationStatus, AdmissionDocumentCompleteness } from "@/types/admissions";

/**
 * Batch-load enough satellite status to derive college-facing business rounds
 * for an applications list page without loading full panels.
 */
export async function loadBusinessJourneySnapshots(input: {
  institutionId: string;
  applications: Array<{ id: string; status: AdmissionApplicationStatus }>;
}): Promise<Map<string, BusinessJourneySnapshot>> {
  const map = new Map<string, BusinessJourneySnapshot>();
  const ids = input.applications.map((a) => a.id);
  for (const app of input.applications) {
    map.set(app.id, {
      applicationStatus: app.status,
      documentsState: null,
      eligibilityStatus: null,
      assessmentState: "not_required",
      interviewState: "not_required",
      counsellorDiscussionStatus: null,
      selectionDecision: null,
      feeDiscussionStatus: null,
      offerStatus: null,
      confirmationStatus: null,
      handoverStatus: null,
    });
  }
  if (ids.length === 0) return map;

  const supabase = await createAuthenticatedServerClient();
  const inst = input.institutionId;

  const [
    docs,
    eligibility,
    attempts,
    interviews,
    counselling,
    selection,
    fees,
    offers,
    confirmations,
    handovers,
  ] = await Promise.all([
    supabase
      .from("admission_application_documents")
      .select("application_id, document_status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_eligibility_reviews")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_assessment_attempts")
      .select("application_id, result, attempt_status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_interviews")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_counsellor_discussions")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_selection_decisions")
      .select("application_id, decision")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_fee_discussions")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_offers")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_confirmations")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
    supabase
      .from("admission_student_handovers")
      .select("application_id, status")
      .eq("institution_id", inst)
      .in("application_id", ids),
  ]);

  const docByApp = new Map<string, string[]>();
  for (const row of docs.data ?? []) {
    const id = row.application_id as string;
    const list = docByApp.get(id) ?? [];
    list.push(String(row.document_status));
    docByApp.set(id, list);
  }

  for (const [id, statuses] of docByApp) {
    const snap = map.get(id);
    if (!snap) continue;
    let state: AdmissionDocumentCompleteness["state"] = "INCOMPLETE";
    if (statuses.some((st) => st === "REJECTED")) state = "ACTION_REQUIRED";
    else if (statuses.some((st) => st === "UNDER_REVIEW" || st === "UPLOADED")) {
      state = "UNDER_REVIEW";
    } else if (statuses.length > 0 && statuses.every((st) => st === "VERIFIED")) {
      state = "COMPLETE";
    }
    snap.documentsState = state;
    snap.documentsSummary = `${statuses.filter((st) => st === "VERIFIED").length} / ${statuses.length} uploaded verified`;
  }

  for (const row of eligibility.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.eligibilityStatus = String(row.status);
  }

  const attemptsByApp = new Map<string, Array<{ result: string | null }>>();
  for (const row of attempts.data ?? []) {
    const id = row.application_id as string;
    const list = attemptsByApp.get(id) ?? [];
    list.push({ result: (row.result as string | null) ?? null });
    attemptsByApp.set(id, list);
  }

  for (const app of input.applications) {
    const snap = map.get(app.id);
    if (!snap) continue;
    const appAttempts = attemptsByApp.get(app.id) ?? [];
    if (appAttempts.length === 0) {
      snap.assessmentState = "pending";
      continue;
    }
    if (appAttempts.some((a) => a.result === "PASS")) snap.assessmentState = "completed";
    else if (appAttempts.some((a) => a.result === "FAIL")) {
      snap.assessmentState = "blocked";
      snap.assessmentDetail = "Failed attempt";
    } else {
      snap.assessmentState = "pending";
      snap.assessmentDetail = "In progress";
    }
  }

  const interviewByApp = new Map<string, string[]>();
  for (const row of interviews.data ?? []) {
    const id = row.application_id as string;
    const list = interviewByApp.get(id) ?? [];
    list.push(String(row.status));
    interviewByApp.set(id, list);
  }
  for (const [id, statuses] of interviewByApp) {
    const snap = map.get(id);
    if (!snap) continue;
    if (statuses.some((st) => st === "COMPLETED")) snap.interviewState = "completed";
    else if (statuses.some((st) => st === "IN_PROGRESS" || st === "SCHEDULED")) {
      snap.interviewState = "pending";
      snap.interviewDetail = "Scheduled";
    } else snap.interviewState = "pending";
  }

  for (const row of counselling.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) {
      snap.counsellorDiscussionStatus = row.status as CounsellorDiscussionStatus;
    }
  }
  for (const row of selection.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.selectionDecision = String(row.decision);
  }
  for (const row of fees.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.feeDiscussionStatus = row.status as FeeDiscussionStatus;
  }

  const offersByApp = new Map<string, string[]>();
  for (const row of offers.data ?? []) {
    const id = row.application_id as string;
    const list = offersByApp.get(id) ?? [];
    list.push(String(row.status));
    offersByApp.set(id, list);
  }
  for (const [id, statuses] of offersByApp) {
    const snap = map.get(id);
    if (!snap) continue;
    if (statuses.includes("ACCEPTED")) snap.offerStatus = "ACCEPTED";
    else if (statuses.includes("ISSUED")) snap.offerStatus = "ISSUED";
    else snap.offerStatus = statuses[0] ?? null;
  }

  for (const row of confirmations.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.confirmationStatus = String(row.status);
  }
  for (const row of handovers.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.handoverStatus = String(row.status);
  }

  return map;
}

export function presentBusinessJourneyForList(snapshot: BusinessJourneySnapshot) {
  return businessRoundPresentation(snapshot);
}
