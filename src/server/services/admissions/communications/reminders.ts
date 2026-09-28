import "server-only";

import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Fire due reminders into the domain-event outbox as REMINDER_DUE.
 * Returns the number of reminders successfully fired.
 */
export async function fireDueReminders(options: { limit?: number } = {}): Promise<number> {
  const service = createServiceRoleClient();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const { data: due } = await service
    .from("admission_communication_reminders")
    .select("*")
    .eq("status", "PENDING")
    .lte("due_at", new Date().toISOString())
    .order("due_at", { ascending: true })
    .limit(limit);

  let fired = 0;
  for (const reminder of due ?? []) {
    const eventKey = `REMINDER_DUE:${reminder.id}`;
    const { error: emitError } = await service.rpc("admissions_emit_domain_event", {
      p_institution_id: reminder.institution_id,
      p_event_type: "REMINDER_DUE",
      p_aggregate_type: reminder.aggregate_type ?? "ADMISSION_REMINDER",
      p_aggregate_id: reminder.aggregate_id,
      p_event_key: eventKey,
      p_payload: {
        reminder_id: reminder.id,
        application_id: reminder.application_id,
        lead_id: reminder.lead_id,
        rule_id: reminder.rule_id,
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
        fired_at: new Date().toISOString(),
        domain_event_id: eventRow?.id ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", reminder.id)
      .eq("institution_id", reminder.institution_id)
      .eq("status", "PENDING");
    if (!updateError) fired += 1;
  }
  return fired;
}
