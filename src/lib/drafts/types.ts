export const FORM_DRAFT_STATUSES = ["SAVING", "SAVED", "OFFLINE", "SAVE_FAILED"] as const;
export type FormDraftStatus = (typeof FORM_DRAFT_STATUSES)[number];

/**
 * Draft domains that may use the shared form-draft store.
 * Irreversible domains stay on explicit submit and are excluded from autosave.
 */
export const FORM_DRAFT_DOMAINS = [
  "admissions.application.draft",
  "admissions.counsellor.discussion",
  "admissions.fee.discussion",
  "admissions.offer.draft",
  "admissions.interview.evaluation",
  "admissions.communication.template",
  "academics.marks.grid",
  "academics.attendance.roster",
  "academics.timetable.weekly",
  "academics.announcement.draft",
  "academics.assessment.questions",
  "placements.drive.draft",
  "placements.offer.draft",
  "super_admin.campus.settings",
  "vendor.profile",
] as const;

export type FormDraftDomain = (typeof FORM_DRAFT_DOMAINS)[number];

/** Domains that must never autosave / auto-finalize. */
export const FORM_DRAFT_EXCLUSIONS = [
  {
    domain: "exam.submission",
    reason: "Irreversible assessment attempt finalize; MET already has dedicated answer autosave.",
  },
  {
    domain: "marks.finalize",
    reason: "Explicit submit / lock / publish with server status gates.",
  },
  {
    domain: "attendance.approve",
    reason: "Explicit submit and correction approval workflows.",
  },
  {
    domain: "payment.capture",
    reason: "Financial confirmation must be user-initiated.",
  },
  {
    domain: "payroll.run",
    reason: "Payroll UI not implemented; runs must be explicit.",
  },
  {
    domain: "placement.publish",
    reason: "Drive / offer / selection publish uses expectedStatus state machine.",
  },
  {
    domain: "lead.create",
    reason: "One-shot create with duplicate checks; no partial lead draft table yet.",
  },
] as const;

export type FormDraftRecord = {
  id: string;
  domain: FormDraftDomain;
  recordKey: string;
  version: number;
  updatedAt: string;
  /** Redacted / structured payload — never log raw contents. */
  payload: Record<string, unknown>;
};

export type FormDraftUpsertInput = {
  domain: FormDraftDomain;
  recordKey: string;
  /** Client-observed version; reject stale writes. */
  expectedVersion: number | null;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
};
