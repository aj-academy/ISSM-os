/**
 * Pure helpers for the Application Activity Timeline.
 * Aggregates authoritative stage events — never fabricates missing stages.
 */

export type ApplicationTimelineTone = "neutral" | "success" | "warning" | "danger";

export type ApplicationTimelineItem = {
  id: string;
  type: string;
  title: string;
  detail?: string;
  occurredAt: string;
  status?: string | null;
  actorLabel?: string | null;
  entityId?: string | null;
  tone?: ApplicationTimelineTone;
};

export type ApplicationTimelineSource = {
  application: {
    id: string;
    created_at: string;
    submitted_at: string | null;
    status: string;
  };
  /** Authoritative document rows — used when verification events were not logged. */
  documents?: Array<{
    id: string;
    document_status: string;
    document_type_name?: string | null;
    submitted_at: string | null;
    verified_at: string | null;
    created_at: string;
    rejection_reason?: string | null;
  }>;
  documentEvents: Array<{
    id: string;
    application_document_id: string;
    to_status: string;
    from_status: string | null;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
    performed_by_name?: string | null;
    document_type_name?: string | null;
  }>;
  /** Authoritative eligibility review row — used when eligibility events were not logged. */
  eligibilityReview?: {
    id: string;
    status: string;
    decision_reason?: string | null;
    reviewed_at?: string | null;
    created_at: string;
    updated_at?: string | null;
  } | null;
  eligibilityEvents: Array<{
    id: string;
    to_status: string;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
  }>;
  metAttempts: Array<{
    id: string;
    status: string;
    test_title: string | null;
    attempt_number: number;
    created_at: string;
    started_at: string | null;
    submitted_at: string | null;
    result: string | null;
    percentage: number | null;
    auto_submitted: boolean;
  }>;
  interviewEvents: Array<{
    id: string;
    interview_id: string;
    event_type: string;
    to_status: string | null;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
  }>;
  selectionEvents: Array<{
    id: string;
    event_type: string;
    to_decision: string | null;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
  }>;
  offerEvents: Array<{
    id: string;
    offer_id: string;
    event_type: string;
    to_status: string | null;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
  }>;
  confirmationEvents: Array<{
    id: string;
    event_type: string;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
  }>;
  handoverEvents: Array<{
    id: string;
    event_type: string;
    reason: string | null;
    remarks: string | null;
    performed_at: string;
  }>;
  r1Events?: Array<{
    id: string;
    event_type: string;
    basis: string | null;
    reason: string | null;
    evidence_result: string | null;
    evidence_score: number | null;
    performed_at: string;
  }>;
};

function toneForStatus(status: string | null | undefined): ApplicationTimelineTone {
  const s = (status ?? "").toUpperCase();
  if (
    s.includes("VERIFIED") ||
    s.includes("ELIGIBLE") ||
    s.includes("SUBMITTED") ||
    s.includes("SELECTED") ||
    s.includes("ISSUED") ||
    s.includes("ACCEPTED") ||
    s.includes("CONFIRMED") ||
    s.includes("COMPLETED") ||
    s.includes("PASS")
  ) {
    return "success";
  }
  if (s.includes("REJECT") || s.includes("FAIL") || s.includes("CANCEL") || s.includes("DECLINE")) {
    return "danger";
  }
  if (s.includes("PENDING") || s.includes("REVIEW") || s.includes("SCHEDULED") || s.includes("EXPIRED")) {
    return "warning";
  }
  return "neutral";
}

function humanize(value: string) {
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function documentTitle(toStatus: string) {
  switch (toStatus) {
    case "UPLOADED":
      return "Document uploaded";
    case "UNDER_REVIEW":
      return "Document under review";
    case "VERIFIED":
      return "Document verified";
    case "REJECTED":
      return "Document rejected";
    default:
      return `Document: ${humanize(toStatus)}`;
  }
}

function metTitle(kind: "SCHEDULED" | "STARTED" | "COMPLETED", status: string) {
  if (kind === "SCHEDULED") return "MET scheduled";
  if (kind === "STARTED") return "MET started";
  if (status === "PENDING_REVIEW") return "MET submitted (pending review)";
  if (status === "EXPIRED") return "MET expired";
  if (status === "CANCELLED") return "MET cancelled";
  return "MET completed";
}

/** Newest-first authoritative timeline. Omits stages with no real events. */
export function buildApplicationTimelineItems(
  source: ApplicationTimelineSource,
): ApplicationTimelineItem[] {
  const items: ApplicationTimelineItem[] = [];

  items.push({
    id: `app-created-${source.application.id}`,
    type: "APPLICATION_CREATED",
    title: "Application created",
    occurredAt: source.application.created_at,
    status: source.application.status,
    entityId: source.application.id,
    tone: "neutral",
  });

  if (source.application.submitted_at) {
    items.push({
      id: `app-submitted-${source.application.id}`,
      type: "APPLICATION_SUBMITTED",
      title: "Application submitted",
      occurredAt: source.application.submitted_at,
      status: "SUBMITTED",
      entityId: source.application.id,
      tone: "success",
    });
  }

  const documentEventKeys = new Set(
    source.documentEvents.map((event) => `${event.application_document_id}:${event.to_status}`),
  );
  for (const event of source.documentEvents) {
    const typeName = event.document_type_name?.trim() || "Document";
    items.push({
      id: `doc-${event.id}`,
      type: `DOCUMENT_${event.to_status}`,
      title: `${documentTitle(event.to_status)} · ${typeName}`,
      detail: event.remarks ?? event.reason ?? undefined,
      occurredAt: event.performed_at,
      status: event.to_status,
      actorLabel: event.performed_by_name ?? null,
      entityId: event.application_document_id,
      tone: toneForStatus(event.to_status),
    });
  }
  // Derive from document rows when event log is sparse (seeded / direct status writes).
  for (const doc of source.documents ?? []) {
    const typeName = doc.document_type_name?.trim() || "Document";
    const uploadedAt = doc.submitted_at ?? doc.created_at;
    if (uploadedAt && !documentEventKeys.has(`${doc.id}:UPLOADED`)) {
      items.push({
        id: `doc-row-upload-${doc.id}`,
        type: "DOCUMENT_UPLOADED",
        title: `${documentTitle("UPLOADED")} · ${typeName}`,
        occurredAt: uploadedAt,
        status: "UPLOADED",
        entityId: doc.id,
        tone: "neutral",
      });
    }
    if (
      doc.document_status === "VERIFIED" &&
      (doc.verified_at || uploadedAt) &&
      !documentEventKeys.has(`${doc.id}:VERIFIED`)
    ) {
      items.push({
        id: `doc-row-verified-${doc.id}`,
        type: "DOCUMENT_VERIFIED",
        title: `${documentTitle("VERIFIED")} · ${typeName}`,
        occurredAt: doc.verified_at ?? uploadedAt,
        status: "VERIFIED",
        entityId: doc.id,
        tone: "success",
      });
    }
    if (
      doc.document_status === "REJECTED" &&
      !documentEventKeys.has(`${doc.id}:REJECTED`)
    ) {
      items.push({
        id: `doc-row-rejected-${doc.id}`,
        type: "DOCUMENT_REJECTED",
        title: `${documentTitle("REJECTED")} · ${typeName}`,
        detail: doc.rejection_reason ?? undefined,
        occurredAt: doc.verified_at ?? uploadedAt,
        status: "REJECTED",
        entityId: doc.id,
        tone: "danger",
      });
    }
  }

  for (const event of source.eligibilityEvents) {
    items.push({
      id: `elig-${event.id}`,
      type: `ELIGIBILITY_${event.to_status}`,
      title: `Eligibility: ${humanize(event.to_status)}`,
      detail: event.remarks ?? event.reason ?? undefined,
      occurredAt: event.performed_at,
      status: event.to_status,
      tone: toneForStatus(event.to_status),
    });
  }
  if (
    source.eligibilityReview &&
    source.eligibilityEvents.length === 0 &&
    source.eligibilityReview.status &&
    source.eligibilityReview.status !== "NOT_STARTED"
  ) {
    const review = source.eligibilityReview;
    items.push({
      id: `elig-row-${review.id}`,
      type: `ELIGIBILITY_${review.status}`,
      title: `Eligibility: ${humanize(review.status)}`,
      detail: review.decision_reason ?? undefined,
      occurredAt: review.reviewed_at ?? review.updated_at ?? review.created_at,
      status: review.status,
      tone: toneForStatus(review.status),
    });
  }

  for (const attempt of source.metAttempts) {
    const label = attempt.test_title?.trim() || `Attempt ${attempt.attempt_number}`;
    items.push({
      id: `met-sched-${attempt.id}`,
      type: "MET_SCHEDULED",
      title: `${metTitle("SCHEDULED", attempt.status)} · ${label}`,
      occurredAt: attempt.created_at,
      status: "SCHEDULED",
      entityId: attempt.id,
      tone: "warning",
    });
    if (attempt.started_at) {
      items.push({
        id: `met-start-${attempt.id}`,
        type: "MET_STARTED",
        title: `${metTitle("STARTED", attempt.status)} · ${label}`,
        occurredAt: attempt.started_at,
        status: "IN_PROGRESS",
        entityId: attempt.id,
        tone: "warning",
      });
    }
    if (attempt.submitted_at) {
      const resultBits = [
        attempt.result,
        attempt.percentage != null ? `${attempt.percentage}%` : null,
        attempt.auto_submitted ? "auto-submitted" : null,
      ]
        .filter(Boolean)
        .join(" · ");
      items.push({
        id: `met-done-${attempt.id}`,
        type: "MET_COMPLETED",
        title: `${metTitle("COMPLETED", attempt.status)} · ${label}`,
        detail: resultBits || undefined,
        occurredAt: attempt.submitted_at,
        status: attempt.status,
        entityId: attempt.id,
        tone: toneForStatus(attempt.result ?? attempt.status),
      });
    } else if (attempt.status === "EXPIRED" || attempt.status === "CANCELLED") {
      items.push({
        id: `met-end-${attempt.id}`,
        type: `MET_${attempt.status}`,
        title: `${metTitle("COMPLETED", attempt.status)} · ${label}`,
        occurredAt: attempt.started_at ?? attempt.created_at,
        status: attempt.status,
        entityId: attempt.id,
        tone: toneForStatus(attempt.status),
      });
    }
  }

  for (const event of source.r1Events ?? []) {
    const score =
      event.evidence_score == null ? null : `score ${event.evidence_score}`;
    items.push({
      id: `r1-${event.id}`,
      type: `R1_${event.event_type}`,
      title:
        event.event_type === "NOT_REQUIRED"
          ? "R1 marked not required"
          : "R1 completed and moved to R2",
      detail: [event.reason, event.basis, event.evidence_result, score].filter(Boolean).join(" · ") || undefined,
      occurredAt: event.performed_at,
      status: event.event_type,
      tone: event.event_type === "NOT_REQUIRED" ? "neutral" : "success",
    });
  }

  for (const event of source.interviewEvents) {
    items.push({
      id: `int-${event.id}`,
      type: event.event_type,
      title: `Interview: ${humanize(event.event_type)}`,
      detail: event.remarks ?? event.reason ?? (event.to_status ? humanize(event.to_status) : undefined),
      occurredAt: event.performed_at,
      status: event.to_status,
      entityId: event.interview_id,
      tone: toneForStatus(event.to_status ?? event.event_type),
    });
  }

  for (const event of source.selectionEvents) {
    items.push({
      id: `sel-${event.id}`,
      type: event.event_type,
      title: `Selection: ${humanize(event.to_decision ?? event.event_type)}`,
      detail: event.remarks ?? event.reason ?? undefined,
      occurredAt: event.performed_at,
      status: event.to_decision,
      tone: toneForStatus(event.to_decision ?? event.event_type),
    });
  }

  for (const event of source.offerEvents) {
    items.push({
      id: `off-${event.id}`,
      type: event.event_type,
      title: `Offer: ${humanize(event.event_type)}`,
      detail: event.remarks ?? event.reason ?? (event.to_status ? humanize(event.to_status) : undefined),
      occurredAt: event.performed_at,
      status: event.to_status,
      entityId: event.offer_id,
      tone: toneForStatus(event.to_status ?? event.event_type),
    });
  }

  for (const event of source.confirmationEvents) {
    items.push({
      id: `conf-${event.id}`,
      type: event.event_type,
      title: `Confirmation: ${humanize(event.event_type)}`,
      detail: event.remarks ?? event.reason ?? undefined,
      occurredAt: event.performed_at,
      status: event.event_type,
      tone: toneForStatus(event.event_type),
    });
  }

  for (const event of source.handoverEvents) {
    items.push({
      id: `hand-${event.id}`,
      type: event.event_type,
      title: `Handover: ${humanize(event.event_type)}`,
      detail: event.remarks ?? event.reason ?? undefined,
      occurredAt: event.performed_at,
      status: event.event_type,
      tone: toneForStatus(event.event_type),
    });
  }

  return items.sort((a, b) => {
    const ta = new Date(a.occurredAt).getTime();
    const tb = new Date(b.occurredAt).getTime();
    if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
    if (Number.isNaN(ta)) return 1;
    if (Number.isNaN(tb)) return -1;
    return tb - ta;
  });
}
