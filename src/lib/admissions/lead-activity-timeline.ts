/**
 * Canonical Lead Journey / Activity timeline builder.
 * Shared by Lead 360 Activity tab and the Lead Desk journey drawer.
 */

import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";
import type { AdmissionLeadSourceAttributionView } from "@/lib/admissions/lead-source-catalogue";
import {
  ADMISSION_CRM_TASK_STATUS_LABELS,
  ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS,
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS,
  admissionLeadSourceLabel,
  type AdmissionCommunicationJob,
  type AdmissionCrmTask,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
} from "@/types/admissions";

export type LeadActivityKind =
  | "followup"
  | "call"
  | "task"
  | "crm"
  | "assignment"
  | "source";

export type LeadActivityEntry = {
  id: string;
  kind: LeadActivityKind;
  title: string;
  detail?: string;
  meta: string;
  tone: "neutral" | "success" | "warning" | "danger";
  time: string;
};

/** Titles for CRM events that are not already rendered from calls/followups/tasks. */
export const CRM_TIMELINE_TITLES: Partial<
  Record<AdmissionLeadCrmEvent["event_type"], string>
> = {
  LEAD_RECEIVED: "Lead received",
  LEAD_IMPORTED: "Lead imported",
  LEAD_CREATED_FROM_INTEGRATION: "Lead created from integration",
  INTEGRATION_DUPLICATE: "Repeat enquiry from integration (duplicate)",
  PHONE_ACTION_OPENED: "Call initiated",
  EMAIL_COMPOSE_OPENED: "Email compose opened",
  WHATSAPP_OPENED: "WhatsApp opened",
  WHATSAPP_INBOUND_RECEIVED: "WhatsApp message received",
  WHATSAPP_OPT_OUT: "WhatsApp opt-out",
  NOTE_ADDED: "Note Added",
  STATUS_CHANGED: "Lead status changed",
  // LEAD_ASSIGNED / LEAD_REASSIGNED → assignment_events only
  // CALL_LOGGED / FOLLOW_UP_* / TASK_* → dedicated collections
};

function communicationJobTitle(job: AdmissionCommunicationJob): string {
  const sent = job.status === "SENT" || job.status === "DELIVERED";
  if (job.channel === "WHATSAPP" && sent) return "Message Sent";
  if (job.channel === "EMAIL" && sent) return "Email Sent";
  if (job.channel === "WHATSAPP") return `WhatsApp ${job.status.toLowerCase()}`;
  if (job.channel === "EMAIL") return `Email ${job.status.toLowerCase()}`;
  return `${job.channel} ${job.status.toLowerCase()}`;
}

export function buildLeadActivityEntries({
  assignmentEvents,
  followups,
  calls,
  tasks = [],
  crmEvents,
  sourceAttributions = [],
  communicationJobs = [],
  timeZone = null,
  intakeReceivedAt = null,
  leadCreatedAt = null,
}: {
  assignmentEvents: AdmissionLeadAssignmentEvent[];
  followups: AdmissionLeadFollowupRecord[];
  calls: AdmissionLeadCall[];
  tasks?: AdmissionCrmTask[];
  crmEvents: AdmissionLeadCrmEvent[];
  sourceAttributions?: AdmissionLeadSourceAttributionView[];
  communicationJobs?: AdmissionCommunicationJob[];
  timeZone?: string | null;
  intakeReceivedAt?: string | null;
  leadCreatedAt?: string | null;
}): LeadActivityEntry[] {
  const noteFollowupIds = new Set(
    crmEvents
      .filter((event) => event.event_type === "NOTE_ADDED" && event.followup_id)
      .map((event) => event.followup_id as string),
  );
  const hasStoredLeadReceived = crmEvents.some((event) => event.event_type === "LEAD_RECEIVED");
  const lifecycleItems: LeadActivityEntry[] = [];
  if (intakeReceivedAt && !hasStoredLeadReceived) {
    lifecycleItems.push({
      id: "lifecycle-lead-received",
      kind: "crm",
      title: "Lead received",
      detail: undefined,
      meta: formatAdmissionDateTime(intakeReceivedAt, timeZone),
      tone: "neutral",
      time: intakeReceivedAt,
    });
  }

  const timelineItems: LeadActivityEntry[] = [
    ...lifecycleItems,
    ...assignmentEvents.map((event) => ({
      id: `assign-${event.id}`,
      kind: "assignment" as const,
      title: `${event.event_type.replaceAll("_", " ")}${
        event.new_owner_name ? ` → ${event.new_owner_name}` : ""
      }`,
      detail: [
        event.previous_owner_name ? `From: ${event.previous_owner_name}` : null,
        event.assignment_mode
          ? `Mode: ${ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[event.assignment_mode]}`
          : null,
        event.reason,
      ]
        .filter(Boolean)
        .join(" · "),
      meta: `${formatAdmissionDateTime(event.performed_at, timeZone)}${
        event.performed_by_name ? ` · ${event.performed_by_name}` : ""
      }`,
      tone: "neutral" as const,
      time: event.performed_at,
    })),
    ...followups
      .map((item) =>
        noteFollowupIds.has(item.id)
          ? null
          : {
              id: `followup-${item.id}`,
              kind: "followup" as const,
              title:
                item.status === "OPEN"
                  ? `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} scheduled · ${item.summary}`
                  : `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} ${
                      item.status === "CANCELLED" ? "cancelled" : "completed"
                    } · ${item.summary}`,
              detail: item.outcome ? `Outcome: ${item.outcome}` : undefined,
              meta: `${formatAdmissionDateTime(item.due_at ?? item.occurred_at, timeZone)}${
                item.created_by_name ? ` · ${item.created_by_name}` : ""
              }`,
              tone:
                item.status === "COMPLETED"
                  ? ("success" as const)
                  : item.status === "CANCELLED"
                    ? ("danger" as const)
                    : ("neutral" as const),
              time: item.due_at ?? item.occurred_at,
            },
      )
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null),
    ...calls.map((call) => ({
      id: `call-${call.id}`,
      kind: "call" as const,
      title: `Call · ${ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}${
        typeof call.duration_seconds === "number" && call.duration_seconds > 0
          ? ` (${call.duration_seconds}s)`
          : ""
      }`,
      detail: call.remarks ?? undefined,
      meta: `${formatAdmissionDateTime(call.called_at, timeZone)}${
        call.staff_name ? ` · ${call.staff_name}` : ""
      }`,
      tone:
        call.outcome === "CONNECTED" || call.outcome === "INTERESTED"
          ? ("success" as const)
          : call.outcome === "WRONG_NUMBER" || call.outcome === "NOT_INTERESTED"
            ? ("danger" as const)
            : call.outcome === "NO_ANSWER" ||
                call.outcome === "BUSY" ||
                call.outcome === "CALLBACK_REQUESTED" ||
                call.outcome === "FOLLOW_UP_REQUIRED" ||
                call.outcome === "VOICEMAIL" ||
                call.outcome === "CALL_DISCONNECTED" ||
                call.outcome === "SWITCH_OFF"
              ? ("warning" as const)
              : ("neutral" as const),
      time: call.called_at,
    })),
    ...tasks.map((task) => ({
      id: `task-${task.id}`,
      kind: "task" as const,
      title: `Task ${ADMISSION_CRM_TASK_STATUS_LABELS[task.status].toLowerCase()} · ${task.title}`,
      detail: task.assigned_to_name ? `Owner: ${task.assigned_to_name}` : undefined,
      meta: formatAdmissionDateTime(task.due_at ?? task.created_at, timeZone),
      tone:
        task.status === "COMPLETED"
          ? ("success" as const)
          : task.status === "CANCELLED"
            ? ("danger" as const)
            : ("neutral" as const),
      time: task.due_at ?? task.created_at,
    })),
    ...crmEvents
      .filter((event) => event.event_type === "FOLLOW_UP_RESCHEDULED")
      .map((event) => ({
        id: `crm-event-${event.id}`,
        kind: "followup" as const,
        title: "Follow-up rescheduled",
        detail:
          event.from_value && event.to_value
            ? `${formatAdmissionDateTime(event.from_value, timeZone)} → ${formatAdmissionDateTime(event.to_value, timeZone)}`
            : undefined,
        meta: `${formatAdmissionDateTime(event.performed_at, timeZone)}${
          event.performed_by_name ? ` · ${event.performed_by_name}` : ""
        }`,
        tone: "warning" as const,
        time: event.performed_at,
      })),
    ...crmEvents
      .filter((event) => CRM_TIMELINE_TITLES[event.event_type])
      .map((event) => {
        const statusDetail =
          event.event_type === "STATUS_CHANGED" && event.from_value && event.to_value
            ? `${event.from_value} → ${event.to_value}`
            : null;
        const noteDetail =
          event.event_type === "NOTE_ADDED" && event.remarks
            ? event.remarks.replace(/^Note:\s*/, "")
            : event.remarks;
        const whatsappStatus =
          event.event_type === "WHATSAPP_OPENED"
            ? String(event.from_value ?? "").trim().toUpperCase()
            : "";
        const title =
          event.event_type === "WHATSAPP_OPENED"
            ? whatsappStatus === "WHATSAPP_SENT_MANUAL"
              ? "WhatsApp sent - manually confirmed"
              : whatsappStatus === "WHATSAPP_COMPOSED"
                ? "WhatsApp message composed"
                : "WhatsApp opened"
            : CRM_TIMELINE_TITLES[event.event_type]!;
        const whatsappDetail =
          event.event_type === "WHATSAPP_OPENED"
            ? [
                event.to_value && event.to_value.startsWith("+")
                  ? `To: ${event.to_value}`
                  : null,
                event.remarks?.trim() || null,
              ]
                .filter(Boolean)
                .join(" · ") || null
            : null;
        const displayTime =
          event.event_type === "LEAD_RECEIVED" && intakeReceivedAt
            ? intakeReceivedAt
            : event.event_type === "LEAD_CREATED_FROM_INTEGRATION" && leadCreatedAt
              ? leadCreatedAt
              : event.performed_at;
        return {
          id: `crm-event-${event.id}`,
          kind: "crm" as const,
          title,
          detail: statusDetail ?? whatsappDetail ?? noteDetail ?? undefined,
          meta: `${formatAdmissionDateTime(displayTime, timeZone)}${
            event.performed_by_name ? ` · ${event.performed_by_name}` : ""
          }`,
          tone:
            event.event_type === "WHATSAPP_OPENED" && whatsappStatus === "WHATSAPP_SENT_MANUAL"
              ? ("success" as const)
              : event.event_type === "WHATSAPP_OPENED" && whatsappStatus === "WHATSAPP_COMPOSED"
                ? ("neutral" as const)
                : event.event_type === "INTEGRATION_DUPLICATE" ||
                    event.event_type === "PHONE_ACTION_OPENED" ||
                    event.event_type === "EMAIL_COMPOSE_OPENED" ||
                    event.event_type === "WHATSAPP_OPENED"
                  ? ("warning" as const)
                  : ("neutral" as const),
          time: displayTime,
        };
      }),
    ...communicationJobs.map((job) => ({
      id: `comm-job-${job.id}`,
      kind: "crm" as const,
      title: communicationJobTitle(job),
      detail:
        job.channel === "WHATSAPP" && (job.status === "SENT" || job.status === "DELIVERED")
          ? [
              job.status === "DELIVERED"
                ? "Delivered. Confirmed by the provider"
                : "Sent. Confirmed by the provider",
              job.custom_subject || null,
            ]
              .filter(Boolean)
              .join(" · ")
          : job.custom_subject || staffDeliveryErrorText(job.last_error_category, job.last_error_message) || undefined,
      meta: formatAdmissionDateTime(job.delivered_at ?? job.sent_at ?? job.created_at, timeZone),
      tone:
        job.status === "FAILED"
          ? ("danger" as const)
          : job.status === "SENT" || job.status === "DELIVERED"
            ? ("success" as const)
            : ("neutral" as const),
      time: job.delivered_at ?? job.sent_at ?? job.created_at,
    })),
    ...sourceAttributions.map((attr) => ({
      id: `source-attr-${attr.id}`,
      kind: "source" as const,
      title: attr.is_primary
        ? `Lead received · ${attr.source_name ?? admissionLeadSourceLabel(attr.source_code)}`
        : attr.origin === "APPLICATION"
          ? `Application channel · ${attr.source_name ?? admissionLeadSourceLabel(attr.source_code)}`
          : `Existing lead received again · ${attr.source_name ?? admissionLeadSourceLabel(attr.source_code)}`,
      detail: attr.form_or_campaign ?? attr.origin,
      meta: formatAdmissionDateTime(attr.first_seen_at, timeZone),
      tone: "neutral" as const,
      time: attr.first_seen_at,
    })),
  ];

  return timelineItems.sort(
    (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime(),
  );
}

/** Header secondary line: activity label (not a lifecycle status). */
export function formatLatestLeadActivityLabel(
  entry: LeadActivityEntry | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!entry?.time) return null;
  const when = formatAdmissionDateTime(entry.time, timeZone);
  if (!when || when === "—") return null;
  return `Last activity: ${entry.title} · ${when}`;
}
