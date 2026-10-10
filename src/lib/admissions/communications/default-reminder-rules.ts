/**
 * Default admissions REMINDER_DUE rules (pure data + helpers).
 *
 * Offset convention (see `reminderDueAt` in the reminders service):
 * `reminder_offset_minutes` is a POSITIVE lead time — minutes BEFORE the
 * anchor. due_at = anchor_at - offset. Negative offsets are rejected by
 * `reminderRuleConfig`, so 1440 means "24 hours before", never -1440.
 *
 * Anchors:
 *  - ASSESSMENT: Phase 5 assessment `scheduled_at`, and MET attempt deadline
 *    (`deadline_at`, else window end `available_until`).
 *  - INTERVIEW: interview `scheduled_at`.
 *  - OFFER_EXPIRY: offer `valid_until` while status = ISSUED.
 */
import type { AdmissionDefaultTemplateCode } from "@/lib/admissions/communications/default-templates";
import { reminderRuleConfig, type AdmissionReminderKind } from "@/lib/admissions/domain-event-policy";

export type AdmissionDefaultReminderRule = {
  kind: Extract<
    AdmissionReminderKind,
    "ASSESSMENT" | "INTERVIEW" | "OFFER_EXPIRY" | "COUNSELLING" | "FEE_DISCUSSION"
  >;
  /** Minutes before the anchor (positive). */
  offsetMinutes: number;
  name: string;
  templateCode: AdmissionDefaultTemplateCode;
};

export const ADMISSION_DEFAULT_REMINDER_RULES: readonly AdmissionDefaultReminderRule[] = [
  { kind: "ASSESSMENT", offsetMinutes: 1440, name: "MET reminder – 24 hours before", templateCode: "MET_REMINDER" },
  { kind: "ASSESSMENT", offsetMinutes: 120, name: "MET reminder – 2 hours before", templateCode: "MET_REMINDER" },
  {
    kind: "INTERVIEW",
    offsetMinutes: 1440,
    name: "Interview reminder – 24 hours before",
    templateCode: "INTERVIEW_REMINDER",
  },
  {
    kind: "INTERVIEW",
    offsetMinutes: 120,
    name: "Interview reminder – 2 hours before",
    templateCode: "INTERVIEW_REMINDER",
  },
  {
    kind: "COUNSELLING",
    offsetMinutes: 1440,
    name: "Counsellor discussion reminder – 24 hours before",
    templateCode: "COUNSELLING_REMINDER",
  },
  {
    kind: "FEE_DISCUSSION",
    offsetMinutes: 1440,
    name: "Fee discussion reminder – 24 hours before",
    templateCode: "FEE_DISCUSSION_REMINDER",
  },
  {
    kind: "OFFER_EXPIRY",
    offsetMinutes: 4320,
    name: "Offer expiry reminder – 3 days before",
    templateCode: "OFFER_EXPIRY_REMINDER",
  },
  {
    kind: "OFFER_EXPIRY",
    offsetMinutes: 1440,
    name: "Offer expiry reminder – 1 day before",
    templateCode: "OFFER_EXPIRY_REMINDER",
  },
] as const;

export function reminderRuleKey(kind: string, offsetMinutes: number) {
  return `${kind}:${offsetMinutes}`;
}

/**
 * Defaults that still need installing, given the conditions of the
 * institution's existing REMINDER_DUE rules. Any existing rule with the same
 * kind + offset counts (enabled or not, whatever its name/template), so staff
 * edits and deactivation are never overridden or duplicated.
 */
export function missingDefaultReminderRules(
  existingConditions: ReadonlyArray<Record<string, unknown> | null | undefined>,
) {
  const have = new Set<string>();
  for (const conditions of existingConditions) {
    const config = reminderRuleConfig(conditions);
    if (config) have.add(reminderRuleKey(config.kind, config.offsetMinutes));
  }
  return ADMISSION_DEFAULT_REMINDER_RULES.filter(
    (rule) => !have.has(reminderRuleKey(rule.kind, rule.offsetMinutes)),
  );
}
