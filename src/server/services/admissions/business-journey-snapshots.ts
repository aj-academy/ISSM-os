import "server-only";

import {
  businessRoundPresentation,
  documentCompletenessWithoutUploads,
  resolveBatchAssessmentState,
  resolveBatchInterviewState,
  type BusinessJourneySnapshot,
  type CounsellorDiscussionStatus,
  type FeeDiscussionStatus,
} from "@/lib/admissions/business-journey";
import { chunkIds } from "@/lib/admissions/application-search";
import { activeStageWaivers, isStageExceptionStage } from "@/lib/admissions/stage-administration";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AdmissionApplicationStatus, AdmissionDocumentCompleteness } from "@/types/admissions";

/** Keep PostgREST `.in()` URL/body size bounded on large Command Center populations. */
const SNAPSHOT_IN_CHUNK = 150;

type QueryResult<T> = { data: T[] | null; error: unknown };

async function selectInChunks<T>(
  ids: readonly string[],
  run: (chunk: string[]) => PromiseLike<QueryResult<T>>,
): Promise<QueryResult<T>> {
  const chunks = chunkIds(ids, SNAPSHOT_IN_CHUNK);
  if (chunks.length === 0) return { data: [], error: null };
  if (chunks.length === 1) {
    const result = await run(chunks[0]!);
    return { data: result.data ?? [], error: result.error };
  }
  const results = await Promise.all(chunks.map((chunk) => run(chunk)));
  const error = results.find((row) => row.error)?.error ?? null;
  return {
    data: results.flatMap((row) => row.data ?? []),
    error,
  };
}

export type BusinessJourneySnapshotApplication = {
  id: string;
  status: AdmissionApplicationStatus;
  /** Offering id used to resolve MET / Interview required mappings. */
  offeringId: string | null;
};

/**
 * Batch-load enough satellite status to derive college-facing business rounds
 * for an applications list page without loading full panels.
 *
 * MET / Interview "not_required" is resolved from offering configuration
 * (required ACTIVE mappings / rounds), not from empty attempt rows alone.
 */
export async function loadBusinessJourneySnapshots(input: {
  institutionId: string;
  applications: BusinessJourneySnapshotApplication[];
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
      stageWaivers: [],
    });
  }
  if (ids.length === 0) return map;

  const supabase = await createAuthenticatedServerClient();
  const inst = input.institutionId;
  const offeringIds = [
    ...new Set(
      input.applications
        .map((a) => a.offeringId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];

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
    requiredAssessments,
    requiredInterviewRounds,
    requiredDocuments,
    metAttempts,
    r1Decisions,
    stageEvents,
    publishedMetTests,
  ] = await Promise.all([
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_application_documents")
        .select("application_id, document_status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_eligibility_reviews")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_assessment_attempts")
        .select(
          "application_id, program_assessment_id, attempt_number, attempt_status, result, score, evaluated_at, pass_marks",
        )
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_interviews")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_counsellor_discussions")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_selection_decisions")
        .select("application_id, decision")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_fee_discussions")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_offers")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_confirmations")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_student_handovers")
        .select("application_id, status")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    offeringIds.length === 0
      ? Promise.resolve({
          data: [] as Array<{ id: string; admission_program_offering_id: string }>,
          error: null,
        })
      : selectInChunks(offeringIds, (chunk) =>
          supabase
            .from("admission_program_assessments")
            .select("id, admission_program_offering_id")
            .eq("institution_id", inst)
            .in("admission_program_offering_id", chunk)
            .eq("status", "ACTIVE")
            .eq("requirement_level", "REQUIRED"),
        ),
    offeringIds.length === 0
      ? Promise.resolve({ data: [] as Array<{ admission_program_offering_id: string }>, error: null })
      : selectInChunks(offeringIds, (chunk) =>
          supabase
            .from("admission_interview_rounds")
            .select("admission_program_offering_id")
            .eq("institution_id", inst)
            .in("admission_program_offering_id", chunk)
            .eq("status", "ACTIVE")
            .eq("is_required", true),
        ),
    offeringIds.length === 0
      ? Promise.resolve({ data: [] as Array<{ admission_program_offering_id: string }>, error: null })
      : selectInChunks(offeringIds, (chunk) =>
          supabase
            .from("admission_document_requirements")
            .select("admission_program_offering_id")
            .eq("institution_id", inst)
            .in("admission_program_offering_id", chunk)
            .eq("status", "ACTIVE")
            .eq("requirement_level", "REQUIRED"),
        ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_met_attempts")
        .select("application_id, status, result, score, percentage, submitted_at")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_r1_decisions")
        .select("application_id, decision, reason")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("admission_journey_stage_events")
        .select("application_id, stage_id, action, performed_at")
        .eq("institution_id", inst)
        .in("application_id", chunk),
    ),
    supabase
      .from("admission_met_tests")
      .select("id")
      .eq("institution_id", inst)
      .eq("status", "PUBLISHED")
      .limit(1),
  ]);

  const requiredAssessmentsByOffering = new Map<string, string[]>();
  for (const row of requiredAssessments.data ?? []) {
    const offeringId = row.admission_program_offering_id as string;
    const list = requiredAssessmentsByOffering.get(offeringId) ?? [];
    list.push(row.id as string);
    requiredAssessmentsByOffering.set(offeringId, list);
  }
  const requiredInterviewOfferings = new Set(
    (requiredInterviewRounds.data ?? []).map((row) => row.admission_program_offering_id as string),
  );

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

  // No upload rows must still honour the offering requirement count.
  // Zero required documents is complete, matching the application detail checklist.
  // A failed requirements query leaves the state unset so the queue cannot skip the gate.
  if (!requiredDocuments.error) {
    const requiredDocumentCounts = new Map<string, number>();
    for (const row of requiredDocuments.data ?? []) {
      const offeringId = row.admission_program_offering_id as string;
      requiredDocumentCounts.set(offeringId, (requiredDocumentCounts.get(offeringId) ?? 0) + 1);
    }
    for (const app of input.applications) {
      if (docByApp.has(app.id) || !app.offeringId) continue;
      const snap = map.get(app.id);
      if (!snap) continue;
      const resolved = documentCompletenessWithoutUploads(
        requiredDocumentCounts.get(app.offeringId) ?? 0,
      );
      snap.documentsState = resolved.state;
      snap.documentsSummary = resolved.summary;
    }
  }

  for (const row of eligibility.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.eligibilityStatus = String(row.status);
  }

  const attemptsByApp = new Map<
    string,
    Array<{
      id: string;
      programAssessmentId: string;
      attemptNumber: number;
      attemptStatus: string;
      result: string | null;
      score: number | null;
      evaluatedAt: string | null;
      passMarks: number | null;
    }>
  >();
  for (const row of attempts.data ?? []) {
    const id = row.application_id as string;
    const list = attemptsByApp.get(id) ?? [];
    list.push({
      id: `${id}:${row.program_assessment_id}:${row.attempt_number}`,
      programAssessmentId: String(row.program_assessment_id),
      attemptNumber: Number(row.attempt_number),
      attemptStatus: String(row.attempt_status),
      result: (row.result as string | null) ?? null,
      score: row.score == null ? null : Number(row.score),
      evaluatedAt: (row.evaluated_at as string | null) ?? null,
      passMarks: row.pass_marks == null ? null : Number(row.pass_marks),
    });
    attemptsByApp.set(id, list);
  }

  const interviewByApp = new Map<string, string[]>();
  for (const row of interviews.data ?? []) {
    const id = row.application_id as string;
    const list = interviewByApp.get(id) ?? [];
    list.push(String(row.status));
    interviewByApp.set(id, list);
  }

  const metByApp = new Map<
    string,
    Array<{
      status: string;
      result: string | null;
      score: number | null;
      percentage: number | null;
      submittedAt: string | null;
    }>
  >();
  for (const row of metAttempts.data ?? []) {
    const id = row.application_id as string;
    const list = metByApp.get(id) ?? [];
    list.push({
      status: String(row.status),
      result: (row.result as string | null) ?? null,
      score: row.score == null ? null : Number(row.score),
      percentage: row.percentage == null ? null : Number(row.percentage),
      submittedAt: (row.submitted_at as string | null) ?? null,
    });
    metByApp.set(id, list);
  }
  const hasPublishedMetTests = !publishedMetTests.error && (publishedMetTests.data?.length ?? 0) > 0;
  const r1ByApp = new Map<string, { decision: "COMPLETED" | "NOT_REQUIRED"; reason: string | null }>();
  for (const row of r1Decisions.data ?? []) {
    const decision = String(row.decision);
    if (decision === "COMPLETED" || decision === "NOT_REQUIRED") {
      r1ByApp.set(row.application_id as string, {
        decision,
        reason: (row.reason as string | null) ?? null,
      });
    }
  }

  for (const app of input.applications) {
    const snap = map.get(app.id);
    if (!snap) continue;
    const offeringId = app.offeringId ?? "";
    const r1 = r1ByApp.get(app.id);
    const assessment = resolveBatchAssessmentState({
      requiredAssessmentIds: offeringId ? (requiredAssessmentsByOffering.get(offeringId) ?? []) : [],
      hasPublishedMetTests,
      attempts: attemptsByApp.get(app.id) ?? [],
      metAttempts: metByApp.get(app.id) ?? [],
      r1Decision: r1?.decision ?? null,
      r1WaiverReason: r1?.reason ?? null,
    });
    snap.assessmentState = assessment.state;
    snap.assessmentDetail = assessment.detail;

    const interview = resolveBatchInterviewState({
      hasRequiredRound: offeringId ? requiredInterviewOfferings.has(offeringId) : false,
      interviewStatuses: interviewByApp.get(app.id) ?? [],
    });
    snap.interviewState = interview.state;
    snap.interviewDetail = interview.detail;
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

  if (!stageEvents.error) {
    const eventsByApp = new Map<
      string,
      Array<{ stageId: "ROUND_2_INTERVIEW" | "ROUND_3_COUNSELLING" | "ROUND_4_FEES"; action: "WAIVE" | "REOPEN"; performedAt: string }>
    >();
    for (const row of stageEvents.data ?? []) {
      const stageId = String(row.stage_id);
      const action = String(row.action);
      if (!isStageExceptionStage(stageId)) continue;
      if (action !== "WAIVE" && action !== "REOPEN") continue;
      const id = String(row.application_id);
      const list = eventsByApp.get(id) ?? [];
      list.push({ stageId, action, performedAt: String(row.performed_at ?? "") });
      eventsByApp.set(id, list);
    }
    for (const [id, events] of eventsByApp) {
      const snap = map.get(id);
      if (snap) snap.stageWaivers = activeStageWaivers(events);
    }
  }

  return map;
}

export function presentBusinessJourneyForList(snapshot: BusinessJourneySnapshot) {
  return businessRoundPresentation(snapshot);
}
