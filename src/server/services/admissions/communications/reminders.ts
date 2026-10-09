import "server-only";

import {
  reminderRuleConfig,
  type AdmissionReminderKind,
  type AdmissionReminderRuleConfig,
} from "@/lib/admissions/communications/policy";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/** A source record a reminder is anchored to (follow-up, attempt, interview, offer). */
export type ReminderAnchor = {
  kind: AdmissionReminderKind;
  id: string;
  institutionId: string;
  at: string;
  leadId: string | null;
  applicationId: string | null;
  /** Domain-event payload key that carries the anchor id (differs per source table). */
  payloadKey: string;
};

type ReminderRow = {
  id: string;
  institution_id: string;
  rule_id: string | null;
  anchor_type: AdmissionReminderKind | null;
  anchor_id: string | null;
  anchor_at: string | null;
  status: "PENDING" | "CANCELLED" | "FIRED";
  due_at: string;
  aggregate_type: string;
  aggregate_id: string;
  application_id: string | null;
  lead_id: string | null;
};

type RuleRow = {
  id: string;
  institution_id: string;
  enabled: boolean;
  conditions: Record<string, unknown> | null;
};

const ANCHOR_BATCH = 500;

type AnchorSource = {
  table: string;
  /** Column used to find upcoming anchors (and the anchor time unless `preferColumn` is set on the row). */
  atColumn: string;
  /** Optional column that overrides `atColumn` as the anchor time when present on the row. */
  preferColumn?: string;
  statusColumn: string;
  activeStatus: string;
  select: string;
  aggregateType: string;
  payloadKey: string;
};

/**
 * A reminder kind may be anchored to several tables. ASSESSMENT covers the
 * Phase 5 assessment attempts (`scheduled_at`) and MET attempts, which are
 * anchored to their deadline (`deadline_at`, else the window end
 * `available_until`) — the moment the student can no longer take the test.
 */
const ANCHOR_SOURCES: Record<AdmissionReminderKind, AnchorSource[]> = {
  FOLLOW_UP: [
    {
      table: "admission_lead_followups",
      atColumn: "due_at",
      statusColumn: "status",
      activeStatus: "OPEN",
      select: "id, institution_id, lead_id, due_at, status",
      aggregateType: "ADMISSION_LEAD",
      payloadKey: "followup_id",
    },
  ],
  ASSESSMENT: [
    {
      table: "admission_assessment_attempts",
      atColumn: "scheduled_at",
      statusColumn: "attempt_status",
      activeStatus: "SCHEDULED",
      select: "id, institution_id, application_id, scheduled_at, attempt_status",
      aggregateType: "ADMISSION_ASSESSMENT",
      payloadKey: "assessment_attempt_id",
    },
    {
      table: "admission_met_attempts",
      atColumn: "available_until",
      preferColumn: "deadline_at",
      statusColumn: "status",
      activeStatus: "SCHEDULED",
      select: "id, institution_id, application_id, available_until, deadline_at, status",
      aggregateType: "ADMISSION_ASSESSMENT",
      payloadKey: "met_attempt_id",
    },
  ],
  INTERVIEW: [
    {
      table: "admission_interviews",
      atColumn: "scheduled_at",
      statusColumn: "status",
      activeStatus: "SCHEDULED",
      select: "id, institution_id, application_id, scheduled_at, status",
      aggregateType: "ADMISSION_INTERVIEW",
      payloadKey: "interview_id",
    },
  ],
  OFFER_EXPIRY: [
    {
      table: "admission_offers",
      atColumn: "valid_until",
      statusColumn: "status",
      activeStatus: "ISSUED",
      select: "id, institution_id, application_id, valid_until, status",
      aggregateType: "ADMISSION_OFFER",
      payloadKey: "offer_id",
    },
  ],
  COUNSELLING: [
    {
      table: "admission_counsellor_discussions",
      atColumn: "scheduled_at",
      statusColumn: "status",
      activeStatus: "SCHEDULED",
      select: "id, institution_id, application_id, scheduled_at, status",
      aggregateType: "ADMISSION_COUNSELLOR_DISCUSSION",
      payloadKey: "counsellor_discussion_id",
    },
  ],
  FEE_DISCUSSION: [
    {
      table: "admission_fee_discussions",
      atColumn: "scheduled_at",
      statusColumn: "status",
      activeStatus: "SCHEDULED",
      select: "id, institution_id, application_id, scheduled_at, status",
      aggregateType: "ADMISSION_FEE_DISCUSSION",
      payloadKey: "fee_discussion_id",
    },
  ],
};

function toAnchor(
  kind: AdmissionReminderKind,
  source: AnchorSource,
  row: Record<string, unknown>,
): ReminderAnchor | null {
  const preferred = source.preferColumn ? row[source.preferColumn] : null;
  const at = typeof preferred === "string" ? preferred : row[source.atColumn];
  if (typeof at !== "string" || row[source.statusColumn] !== source.activeStatus) return null;
  return {
    kind,
    id: String(row.id),
    institutionId: String(row.institution_id),
    at,
    leadId: typeof row.lead_id === "string" ? row.lead_id : null,
    applicationId: typeof row.application_id === "string" ? row.application_id : null,
    payloadKey: source.payloadKey,
  };
}

/** When a reminder should fire; `null` once the anchor itself has passed. */
export function reminderDueAt(anchorAt: string, offsetMinutes: number, now: Date) {
  const anchorMs = Date.parse(anchorAt);
  if (Number.isNaN(anchorMs) || anchorMs <= now.getTime()) return null;
  const dueMs = Math.max(anchorMs - offsetMinutes * 60_000, now.getTime());
  return new Date(dueMs).toISOString();
}

async function loadActiveAnchors(
  service: ServiceClient,
  rule: RuleRow,
  kind: AdmissionReminderKind,
  now: Date,
  extraIds: string[],
): Promise<Map<string, ReminderAnchor>> {
  const anchors = new Map<string, ReminderAnchor>();
  for (const source of ANCHOR_SOURCES[kind]) {
    const { data: upcoming } = await service
      .from(source.table)
      .select(source.select)
      .eq("institution_id", rule.institution_id)
      .eq(source.statusColumn, source.activeStatus)
      .gt(source.atColumn, now.toISOString())
      .order(source.atColumn, { ascending: true })
      .limit(ANCHOR_BATCH);
    for (const row of (upcoming ?? []) as unknown as Record<string, unknown>[]) {
      const anchor = toAnchor(kind, source, row);
      if (anchor && Date.parse(anchor.at) > now.getTime()) anchors.set(anchor.id, anchor);
    }
  }
  const missing = extraIds.filter((id) => !anchors.has(id));
  if (missing.length > 0) {
    for (const source of ANCHOR_SOURCES[kind]) {
      const { data: rows } = await service
        .from(source.table)
        .select(source.select)
        .eq("institution_id", rule.institution_id)
        .in("id", missing);
      for (const row of (rows ?? []) as unknown as Record<string, unknown>[]) {
        const anchor = toAnchor(kind, source, row);
        if (anchor && Date.parse(anchor.at) > now.getTime()) anchors.set(anchor.id, anchor);
      }
    }
  }
  return anchors;
}

async function cancelReminder(service: ServiceClient, reminder: ReminderRow, reason: string) {
  await service
    .from("admission_communication_reminders")
    .update({ status: "CANCELLED", cancelled_reason: reason, updated_at: new Date().toISOString() })
    .eq("id", reminder.id)
    .eq("institution_id", reminder.institution_id)
    .eq("status", "PENDING");
}

async function planRuleReminders(
  service: ServiceClient,
  rule: RuleRow,
  config: AdmissionReminderRuleConfig,
  now: Date,
) {
  const aggregateType = ANCHOR_SOURCES[config.kind][0]!.aggregateType;
  const { data: existingRows } = await service
    .from("admission_communication_reminders")
    .select("*")
    .eq("institution_id", rule.institution_id)
    .eq("rule_id", rule.id)
    .in("status", ["PENDING", "FIRED"]);
  const existing = (existingRows ?? []) as ReminderRow[];
  const pending = existing.filter((row) => row.status === "PENDING");

  const anchors = await loadActiveAnchors(
    service,
    rule,
    config.kind,
    now,
    pending.map((row) => row.anchor_id).filter((id): id is string => Boolean(id)),
  );

  let created = 0;
  let cancelled = 0;

  for (const row of pending) {
    const anchor = row.anchor_id ? anchors.get(row.anchor_id) : undefined;
    if (!anchor || row.anchor_type !== config.kind) {
      await cancelReminder(service, row, "ANCHOR_INACTIVE");
      cancelled += 1;
      continue;
    }
    const expectedDue = reminderDueAt(anchor.at, config.offsetMinutes, now);
    const sameAnchorTime = row.anchor_at && Date.parse(row.anchor_at) === Date.parse(anchor.at);
    if (!sameAnchorTime || !expectedDue) {
      await cancelReminder(service, row, "RESCHEDULED");
      cancelled += 1;
    }
  }

  for (const anchor of anchors.values()) {
    const anchorMs = Date.parse(anchor.at);
    const alreadyCovered = existing.some(
      (row) =>
        row.anchor_id === anchor.id &&
        row.anchor_at !== null &&
        Date.parse(row.anchor_at) === anchorMs &&
        (row.status === "FIRED" || row.status === "PENDING"),
    );
    if (alreadyCovered) continue;
    const dueAt = reminderDueAt(anchor.at, config.offsetMinutes, now);
    if (!dueAt) continue;
    const { error } = await service.from("admission_communication_reminders").insert({
      institution_id: anchor.institutionId,
      event_type: "REMINDER_DUE",
      aggregate_type: aggregateType,
      aggregate_id: config.kind === "FOLLOW_UP" && anchor.leadId ? anchor.leadId : anchor.id,
      application_id: anchor.applicationId,
      lead_id: anchor.leadId,
      rule_id: rule.id,
      anchor_type: config.kind,
      anchor_id: anchor.id,
      anchor_at: anchor.at,
      due_at: dueAt,
      status: "PENDING",
    });
    if (!error) created += 1;
    else if (error.code !== "23505") {
      logger.error("reminder insert failed", { code: error.code, ruleId: rule.id });
    }
  }
  return { created, cancelled };
}

/**
 * Reconciles reminders against configured REMINDER_DUE rules: creates missing
 * reminders, reschedules when the source time moved, and cancels reminders
 * whose rule was disabled or whose source record is no longer active.
 * Safe to re-run; a partial unique index keeps one PENDING row per anchor.
 */
export async function planReminders(options: { now?: Date } = {}) {
  const service = createServiceRoleClient();
  const now = options.now ?? new Date();
  const { data: ruleRows, error } = await service
    .from("admission_automation_rules")
    .select("id, institution_id, enabled, conditions")
    .eq("event_type", "REMINDER_DUE");
  if (error) {
    logger.error("planReminders rules load failed", { code: error.code });
    return { created: 0, cancelled: 0 };
  }

  let created = 0;
  let cancelled = 0;
  for (const rule of (ruleRows ?? []) as RuleRow[]) {
    const config = reminderRuleConfig(rule.conditions);
    if (!rule.enabled || !config) {
      const { data: stale } = await service
        .from("admission_communication_reminders")
        .select("*")
        .eq("institution_id", rule.institution_id)
        .eq("rule_id", rule.id)
        .eq("status", "PENDING");
      for (const row of (stale ?? []) as ReminderRow[]) {
        await cancelReminder(service, row, "RULE_DISABLED");
        cancelled += 1;
      }
      continue;
    }
    const result = await planRuleReminders(service, rule, config, now);
    created += result.created;
    cancelled += result.cancelled;
  }
  return { created, cancelled };
}

/** Returns the live anchor when the reminder is still valid to fire, else null. */
async function resolveValidAnchor(
  service: ServiceClient,
  reminder: ReminderRow,
  now: Date,
): Promise<ReminderAnchor | null> {
  if (!reminder.rule_id || !reminder.anchor_type || !reminder.anchor_id || !reminder.anchor_at) {
    return null;
  }
  const { data: rule } = await service
    .from("admission_automation_rules")
    .select("id, institution_id, enabled, conditions")
    .eq("id", reminder.rule_id)
    .eq("institution_id", reminder.institution_id)
    .maybeSingle();
  const config = rule ? reminderRuleConfig((rule as RuleRow).conditions) : null;
  if (!rule || !(rule as RuleRow).enabled || !config || config.kind !== reminder.anchor_type) return null;
  for (const source of ANCHOR_SOURCES[reminder.anchor_type]) {
    const { data: row } = await service
      .from(source.table)
      .select(source.select)
      .eq("id", reminder.anchor_id)
      .eq("institution_id", reminder.institution_id)
      .maybeSingle();
    const anchor = row
      ? toAnchor(reminder.anchor_type, source, row as unknown as Record<string, unknown>)
      : null;
    if (!anchor) continue;
    if (Date.parse(anchor.at) !== Date.parse(reminder.anchor_at)) return null;
    return Date.parse(anchor.at) > now.getTime() ? anchor : null;
  }
  return null;
}

/**
 * Fire due reminders into the domain-event outbox as REMINDER_DUE.
 * Reminders whose rule or source record changed are cancelled, not fired.
 * Returns the number of reminders successfully fired.
 */
export async function fireDueReminders(options: { limit?: number; now?: Date } = {}): Promise<number> {
  const service = createServiceRoleClient();
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const { data: due } = await service
    .from("admission_communication_reminders")
    .select("*")
    .eq("status", "PENDING")
    .lte("due_at", now.toISOString())
    .order("due_at", { ascending: true })
    .limit(limit);

  let fired = 0;
  for (const reminder of (due ?? []) as ReminderRow[]) {
    const anchor = await resolveValidAnchor(service, reminder, now);
    if (!anchor) {
      await cancelReminder(service, reminder, "STALE_AT_FIRE");
      continue;
    }
    const eventKey = `REMINDER_DUE:${reminder.id}`;
    const { error: emitError } = await service.rpc("admissions_emit_domain_event", {
      p_institution_id: reminder.institution_id,
      p_event_type: "REMINDER_DUE",
      p_aggregate_type: reminder.aggregate_type,
      p_aggregate_id: reminder.aggregate_id,
      p_event_key: eventKey,
      p_payload: {
        reminder_id: reminder.id,
        reminder_kind: reminder.anchor_type,
        application_id: reminder.application_id,
        lead_id: reminder.lead_id,
        rule_id: reminder.rule_id,
        [anchor.payloadKey]: reminder.anchor_id,
      },
    });
    if (emitError) continue;

    const { data: eventRow } = await service
      .from("admission_domain_events")
      .select("id")
      .eq("institution_id", reminder.institution_id)
      .eq("event_key", eventKey)
      .maybeSingle();

    const { error: updateError } = await service
      .from("admission_communication_reminders")
      .update({
        status: "FIRED",
        fired_at: now.toISOString(),
        domain_event_id: eventRow?.id ?? null,
        updated_at: now.toISOString(),
      })
      .eq("id", reminder.id)
      .eq("institution_id", reminder.institution_id)
      .eq("status", "PENDING");
    if (!updateError) fired += 1;
  }
  return fired;
}
