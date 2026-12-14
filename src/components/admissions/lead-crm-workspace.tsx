"use client";

import {
  useActionState,
  useEffect,
  useId,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarPlus,
  ChevronDown,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Phone,
} from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { LeadDeleteDialog } from "@/components/admissions/lead-delete-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsModal,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  admissionsControlClassName,
  admissionsTextareaClassName,
  toneForLeadStatus,
  type TimelineItem,
} from "@/components/admissions/ui";
import {
  addLeadFollowupAction,
  addLeadNoteAction,
  changeLeadStatusAction,
  convertLeadAction,
  logLeadChannelInitiationAction,
  type AdmissionsLeadsCrmDelta,
} from "@/server/actions/admissions-leads";
import {
  cancelCrmTaskAction,
  cancelFollowupAction,
  completeCrmTaskAction,
  completeFollowupAction,
  createCrmTaskAction,
  createScheduledFollowupAction,
  logCallAction,
  rescheduleFollowupAction,
  type AdmissionsCrmDelta,
} from "@/server/actions/admissions-crm";
import { changeLeadPrimarySourceAction } from "@/server/actions/admissions-lead-sources";
import { CommunicationsHistorySection } from "@/components/admissions/automation/communications-history";
import { StudentEmailComposer } from "@/components/admissions/student-email-composer";
import { ManualEmailComposer } from "@/components/email/manual-email-composer";
import { WhatsAppManualComposer } from "@/components/admissions/whatsapp-manual-composer";
import type { WhatsAppConsentStatus } from "@/lib/admissions/communications/whatsapp-security";
import { SourceIntelligenceCard } from "@/components/admissions/source-intelligence-card";
import {
  LeadAdmissionJourneyPreview,
  buildLeadAdmissionJourneySteps,
} from "@/components/admissions/lead-admission-journey-preview";
import { LeadCommunicationComposerShell } from "@/components/admissions/lead-communication-composer-shell";
import { LeadAssignDialog } from "@/components/admissions/lead-assign-dialog";
import {
  buildSourceIntelligenceView,
  type SourcePrimaryChangeEntry,
} from "@/lib/admissions/source-intelligence";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  admissionsTelHref,
  admissionsWhatsAppChatUrl,
} from "@/lib/admissions/phone-links";
import { leadListJourney } from "@/lib/admissions/lead-list-presentation";
import { extractLatestReassignmentHint } from "@/lib/admissions/lead-journey-hint";
import { cn } from "@/lib/utils";
import type {
  AdmissionLeadSourceAttributionView,
  AdmissionLeadSourceOption,
} from "@/lib/admissions/lead-source-catalogue";
import type {
  AdmissionLeadCrmEvent,
  AdmissionLeadIntakeReceiptSummary,
} from "@/server/services/admissions/crm-events";
import {
  ADMISSION_CRM_TASK_STATUS_LABELS,
  ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS,
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_CALL_OUTCOMES,
  ADMISSION_LEAD_FOLLOWUP_STATUS_LABELS,
  ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS,
  ADMISSION_LEAD_FOLLOWUP_TYPES,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_TRANSITIONS,
  admissionLeadDisplayName,
  admissionLeadSourceLabel,
  type AdmissionApplicant,
  type AdmissionCommunicationJob,
  type AdmissionCommunicationTemplate,
  type AdmissionCrmTask,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
  type AdmissionLeadStatus,
} from "@/types/admissions";

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type StaffOption = { id: string; full_name: string; email: string; role_code?: string };
type OfferingOption = { id: string; label: string };
type OfferingUniversityOption = {
  offeringId: string;
  awardingUniversityId: string;
  name: string;
  code: string;
};

export type LeadCrmWorkspaceProps = {
  lead: AdmissionLeadListItem;
  followups: AdmissionLeadFollowupRecord[];
  calls: AdmissionLeadCall[];
  tasks: AdmissionCrmTask[];
  matchingApplicants: AdmissionApplicant[];
  staffOptions: StaffOption[];
  openOfferings: OfferingOption[];
  offeringUniversities?: OfferingUniversityOption[];
  institutionId: string;
  canManageLeads: boolean;
  canManageApplications: boolean;
  canManageLeadOps?: boolean;
  /** Assign / reassign ownership — Admin + GSA only (not Manager). */
  canAssignLeads?: boolean;
  /** Deny-by-default student-record email (server still enforces). */
  canSendStudentRecordEmail?: boolean;
  canScheduleStudentRecordEmail?: boolean;
  /** Freeform composer (Workflow B). Server still enforces write_custom. */
  canWriteCustomEmailContent?: boolean;
  institutionSenderLabel?: string;
  canManageLeadSources?: boolean;
  assignmentEvents?: AdmissionLeadAssignmentEvent[];
  crmEvents?: AdmissionLeadCrmEvent[];
  intakeReceipts?: AdmissionLeadIntakeReceiptSummary[];
  sourceAttributions?: AdmissionLeadSourceAttributionView[];
  primarySourceChanges?: SourcePrimaryChangeEntry[];
  activeSources?: AdmissionLeadSourceOption[];
  communicationJobs?: AdmissionCommunicationJob[];
  canViewCommunicationHistory?: boolean;
  whatsappTemplates?: AdmissionCommunicationTemplate[];
  whatsappConsentStatus?: WhatsAppConsentStatus | null;
  whatsappInboxSummary?: {
    conversationId: string | null;
    status: string | null;
    assignedCounsellorName: string | null;
    lastInboundAt: string | null;
    lastMessagePreview: string | null;
    serviceWindowExpiresAt: string | null;
    windowOpen: boolean;
    unreadInboundCount: number;
    consentStatus: string | null;
    lastOutboundDeliveryStatus: string | null;
  } | null;
  roleLabel: string;
  /** Institution IANA zone. Omitted values display in UTC, never the browser zone. */
  timeZone?: string | null;
  /**
   * True when Automation WhatsApp channel is enabled with secrets.
   * Does not unlock free-text send — composer stays honest.
   */
  whatsAppProviderConfigured?: boolean;
};

type CrmTab = "activity" | "followups" | "calls" | "tasks" | "application";

type ActivityKind = "followup" | "call" | "task" | "assignment" | "crm" | "source";

type ModalState =
  | { kind: "followup" }
  | { kind: "note" }
  | { kind: "call" }
  | { kind: "task" }
  | { kind: "status" }
  | { kind: "assign" }
  | { kind: "convert" }
  | { kind: "primary-source" }
  | { kind: "followup-action"; intent: "complete" | "reschedule" | "cancel"; item: AdmissionLeadFollowupRecord }
  | null;

type CrmDeltaPayload = AdmissionsCrmDelta & AdmissionsLeadsCrmDelta;

type ActionOutcome = {
  ok: boolean;
  message: string;
  convertedApplicationId?: string;
  delta?: CrmDeltaPayload;
};

type DatePreset = "all" | "today" | "7d" | "30d" | "custom";

type ActivityEntry = TimelineItem & { time: string; kind: ActivityKind };

function createClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function upsertById<T extends { id: string }>(current: T[], item: T | null | undefined): T[] {
  if (!item) return current;
  const idx = current.findIndex((row) => row.id === item.id);
  if (idx === -1) return [item, ...current];
  const next = [...current];
  next[idx] = { ...current[idx], ...item };
  return next;
}

function mergeCrmEvents(
  current: AdmissionLeadCrmEvent[],
  incoming: AdmissionLeadCrmEvent[] | undefined,
): AdmissionLeadCrmEvent[] {
  if (!incoming || incoming.length === 0) return current;
  const byId = new Map<string, AdmissionLeadCrmEvent>();
  for (const row of current) byId.set(row.id, row);
  for (const row of incoming) byId.set(row.id, row);
  return [...byId.values()].sort(
    (a, b) => new Date(b.performed_at).getTime() - new Date(a.performed_at).getTime(),
  );
}

const CRM_TABS: Array<{ id: CrmTab; label: string }> = [
  { id: "activity", label: "Activity" },
  { id: "followups", label: "Follow-ups" },
  { id: "calls", label: "Calls" },
  { id: "tasks", label: "Tasks" },
  { id: "application", label: "Application" },
];

const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  followup: "Follow-ups",
  call: "Calls",
  task: "Tasks",
  assignment: "Assignment",
  crm: "Intake",
  source: "Source",
};

const ACTIVITY_KINDS = Object.keys(ACTIVITY_KIND_LABELS) as ActivityKind[];

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: "all", label: "All time" },
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "custom", label: "Custom" },
];

const ACTIVITY_PAGE_SIZE = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const CRM_TIMELINE_TITLES: Partial<Record<AdmissionLeadCrmEvent["event_type"], string>> = {
  LEAD_RECEIVED: "Lead received",
  LEAD_IMPORTED: "Lead imported",
  LEAD_CREATED_FROM_INTEGRATION: "Lead created from integration",
  INTEGRATION_DUPLICATE: "Repeat enquiry from integration (duplicate)",
  PHONE_ACTION_OPENED: "Phone dialer opened",
  EMAIL_COMPOSE_OPENED: "Email compose opened",
  WHATSAPP_OPENED: "WhatsApp opened",
  NOTE_ADDED: "Internal note added",
  STATUS_CHANGED: "Lead status changed",
  // LEAD_ASSIGNED / LEAD_REASSIGNED are rendered from assignment_events only
  // to avoid duplicate timeline rows.
};

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function formatDateTime(value: string | null, timeZone?: string | null) {
  return formatAdmissionDateTime(value, timeZone);
}

function isFollowupOpenDue(followup: AdmissionLeadFollowupRecord) {
  return followup.status === "OPEN" && Boolean(followup.due_at);
}

function isFollowupHistoryLog(followup: AdmissionLeadFollowupRecord) {
  return followup.status !== "OPEN" || !followup.due_at;
}

function parseLocalDate(value: string, endOfDay: boolean) {
  if (!value) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function resolveDateRange(
  preset: DatePreset,
  nowMs: number,
  customFrom: string,
  customTo: string,
): { start: number | null; end: number | null } {
  switch (preset) {
    case "today": {
      const start = new Date(nowMs);
      start.setHours(0, 0, 0, 0);
      return { start: start.getTime(), end: null };
    }
    case "7d":
      return { start: nowMs - 7 * DAY_MS, end: null };
    case "30d":
      return { start: nowMs - 30 * DAY_MS, end: null };
    case "custom":
      return { start: parseLocalDate(customFrom, false), end: parseLocalDate(customTo, true) };
    default:
      return { start: null, end: null };
  }
}

function buildActivityEntries({
  assignmentEvents,
  followups,
  calls,
  tasks,
  crmEvents,
  sourceAttributions,
  communicationJobs = [],
  timeZone = null,
  intakeReceivedAt = null,
  leadCreatedAt = null,
}: {
  assignmentEvents: AdmissionLeadAssignmentEvent[];
  followups: AdmissionLeadFollowupRecord[];
  calls: AdmissionLeadCall[];
  tasks: AdmissionCrmTask[];
  crmEvents: AdmissionLeadCrmEvent[];
  sourceAttributions: AdmissionLeadSourceAttributionView[];
  communicationJobs?: AdmissionCommunicationJob[];
  timeZone?: string | null;
  /** Original partner/intake receipt time — display only; does not rewrite CRM rows. */
  intakeReceivedAt?: string | null;
  leadCreatedAt?: string | null;
}): ActivityEntry[] {
  const noteFollowupIds = new Set(
    crmEvents
      .filter((event) => event.event_type === "NOTE_ADDED" && event.followup_id)
      .map((event) => event.followup_id as string),
  );
  const hasStoredLeadReceived = crmEvents.some((event) => event.event_type === "LEAD_RECEIVED");
  const lifecycleItems: ActivityEntry[] = [];
  if (intakeReceivedAt && !hasStoredLeadReceived) {
    lifecycleItems.push({
      id: "lifecycle-lead-received",
      kind: "crm",
      title: "Lead received",
      detail: undefined,
      meta: formatDateTime(intakeReceivedAt, timeZone),
      tone: "neutral",
      time: intakeReceivedAt,
    });
  }
  const timelineItems: ActivityEntry[] = [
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
      meta: `${formatDateTime(event.performed_at, timeZone)}${
        event.performed_by_name ? ` · ${event.performed_by_name}` : ""
      }`,
      tone: "neutral" as const,
      time: event.performed_at,
    })),
    ...followups.map((item) =>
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
            meta: `${formatDateTime(item.due_at ?? item.occurred_at, timeZone)}${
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
    ).filter((entry): entry is NonNullable<typeof entry> => entry !== null),
    ...calls.map((call) => ({
      id: `call-${call.id}`,
      kind: "call" as const,
      title: `Call · ${ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}${
        typeof call.duration_seconds === "number" && call.duration_seconds > 0
          ? ` (${call.duration_seconds}s)`
          : ""
      }`,
      detail: call.remarks ?? undefined,
      meta: `${formatDateTime(call.called_at, timeZone)}${call.staff_name ? ` · ${call.staff_name}` : ""}`,
      tone:
        call.outcome === "CONNECTED"
          ? ("success" as const)
          : call.outcome === "NO_ANSWER" || call.outcome === "BUSY"
            ? ("warning" as const)
            : ("neutral" as const),
      time: call.called_at,
    })),
    ...tasks.map((task) => ({
      id: `task-${task.id}`,
      kind: "task" as const,
      title: `Task ${ADMISSION_CRM_TASK_STATUS_LABELS[task.status].toLowerCase()} · ${task.title}`,
      detail: task.assigned_to_name ? `Owner: ${task.assigned_to_name}` : undefined,
      meta: formatDateTime(task.due_at ?? task.created_at, timeZone),
      tone:
        task.status === "COMPLETED"
          ? ("success" as const)
          : task.status === "CANCELLED"
            ? ("danger" as const)
            : ("neutral" as const),
      time: task.due_at ?? task.created_at,
    })),
    // Reschedule is not otherwise visible on the timeline (the follow-up item
    // above only reflects its current due date), so surface it distinctly.
    ...crmEvents
      .filter((event) => event.event_type === "FOLLOW_UP_RESCHEDULED")
      .map((event) => ({
        id: `crm-event-${event.id}`,
        kind: "followup" as const,
        title: "Follow-up rescheduled",
        detail:
          event.from_value && event.to_value
            ? `${formatDateTime(event.from_value, timeZone)} → ${formatDateTime(event.to_value, timeZone)}`
            : undefined,
        meta: `${formatDateTime(event.performed_at, timeZone)}${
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
        // Display-only: "Lead received" uses original intake time when known.
        // Stored performed_at is left unchanged for auditing.
        const displayTime =
          event.event_type === "LEAD_RECEIVED" && intakeReceivedAt
            ? intakeReceivedAt
            : event.event_type === "LEAD_CREATED_FROM_INTEGRATION" && leadCreatedAt
              ? leadCreatedAt
              : event.performed_at;
        return {
          id: `crm-event-${event.id}`,
          kind: "crm" as const,
          title: CRM_TIMELINE_TITLES[event.event_type]!,
          detail: statusDetail ?? noteDetail ?? undefined,
          meta: `${formatDateTime(displayTime, timeZone)}${
            event.performed_by_name ? ` · ${event.performed_by_name}` : ""
          }`,
          tone:
            event.event_type === "INTEGRATION_DUPLICATE" ||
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
      title: `${job.channel} ${job.status.toLowerCase()}`,
      detail: job.custom_subject || job.last_error_message || undefined,
      meta: formatDateTime(job.delivered_at ?? job.sent_at ?? job.created_at, timeZone),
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
      meta: formatDateTime(attr.first_seen_at, timeZone),
      tone: "neutral" as const,
      time: attr.first_seen_at,
    })),
  ];
  return timelineItems.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
}

/* -------------------------------------------------------------------------- */
/* Small presentational pieces                                                */
/* -------------------------------------------------------------------------- */

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-[var(--issm-radius-control)] bg-[var(--issm-bg)]/70 px-3 py-2">
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-0.5 break-words text-sm font-semibold text-[var(--issm-ink)] [overflow-wrap:anywhere]">
        {children}
      </p>
    </div>
  );
}

/**
 * Key/value row for Contact + Lead details.
 * Mobile (<=640px): stacked label above value, left-aligned, wrap long emails/IDs.
 * Desktop: two-column label | value.
 * Inline overflowWrap beats prior flex+truncate clipping on long tokens.
 */
function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 max-w-full flex-col items-stretch gap-0.5 py-2 text-sm sm:flex-row sm:items-start sm:gap-4 sm:py-1.5">
      <dt className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)] sm:w-28 sm:shrink-0 sm:pt-0.5 sm:text-xs">
        {label}
      </dt>
      <dd
        className="m-0 min-w-0 flex-1 text-left font-medium text-[var(--issm-ink)] sm:text-right [&_a]:inline [&_a]:max-w-full"
        style={{ overflowWrap: "anywhere", wordBreak: "break-word" }}
      >
        {value}
      </dd>
    </div>
  );
}

function ListEmpty({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 rounded-lg border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-4 py-6 text-center text-sm text-[var(--issm-muted)]">
      {children}
    </p>
  );
}

function RowCard({ children }: { children: ReactNode }) {
  return (
    <li className="list-none rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 text-sm">
      {children}
    </li>
  );
}

function TabHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="m-0 text-sm font-bold text-[var(--issm-ink)]">{title}</h3>
        {description ? (
          <p className="m-0 text-xs text-[var(--issm-muted)]">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 items-center rounded-md px-3 text-xs font-semibold transition-colors",
        active
          ? "bg-[var(--issm-brand)] text-white"
          : "bg-transparent text-[var(--issm-muted)] hover:bg-[var(--issm-bg)] hover:text-[var(--issm-ink)]",
      )}
    >
      {children}
    </button>
  );
}

function ActivityFilterToggle({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs font-semibold transition-colors",
        active
          ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-brand)]"
          : "border-[var(--issm-line)] bg-[var(--issm-surface)] text-[var(--issm-muted)] hover:border-[var(--issm-ink)]/20 hover:text-[var(--issm-ink)]",
      )}
    >
      {children}
    </button>
  );
}

function MoreMenu({
  items,
}: {
  items: Array<{ key: string; label: string; onSelect?: () => void; href?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();

  const itemClass =
    "block w-full cursor-pointer rounded-md px-3 py-3 text-left text-sm font-medium text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]";

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-10 gap-1"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(true)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
        More
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </Button>
      <AdmissionsModal
        open={open}
        onClose={() => setOpen(false)}
        title="Lead actions"
        size="sm"
      >
        <div id={menuId} role="menu" className="space-y-1">
          {items.map((item) =>
            item.href ? (
              <Link
                key={item.key}
                role="menuitem"
                href={item.href}
                className={itemClass}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className={itemClass}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {item.label}
              </button>
            ),
          )}
        </div>
      </AdmissionsModal>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Generic modal form shell                                                   */
/* -------------------------------------------------------------------------- */

function ActionModal({
  title,
  description,
  submitLabel,
  pendingLabel,
  size = "md",
  submit,
  onSuccess,
  onClose,
  submitDisabled = false,
  clientManaged = true,
  refreshOnSuccess = false,
  children,
}: {
  title: string;
  description?: string;
  submitLabel: string;
  pendingLabel: string;
  size?: "sm" | "md" | "lg";
  submit: (formData: FormData) => Promise<ActionOutcome>;
  onSuccess?: (outcome: ActionOutcome) => void;
  onClose: () => void;
  submitDisabled?: boolean;
  clientManaged?: boolean;
  refreshOnSuccess?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const formId = useId();
  const { report } = useGuardedMutation();
  const [requestId, setRequestId] = useState(() => createClientRequestId());
  const [result, action, pending] = useActionState(
    async (_prev: ActionOutcome | null, formData: FormData): Promise<ActionOutcome> => {
      if (clientManaged) {
        if (!formData.has("clientManaged")) formData.set("clientManaged", "true");
        if (!formData.has("clientRequestId")) formData.set("clientRequestId", requestId);
      }
      let next: ActionOutcome;
      try {
        next = await submit(formData);
      } catch {
        return {
          ok: false,
          message: "Unable to reach the server. Your input is preserved — please retry.",
        };
      }
      if (next.ok) {
        setRequestId(createClientRequestId());
        onSuccess?.(next);
        report({ ok: true, message: next.message });
        if (next.convertedApplicationId) {
          router.push(`/admissions/applications/${next.convertedApplicationId}`);
        } else if (refreshOnSuccess) {
          router.refresh();
        }
        onClose();
      }
      return next;
    },
    null,
  );

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title={title}
      description={description}
      size={size}
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            size="sm"
            disabled={pending || submitDisabled}
            loading={pending}
            loadingLabel={pendingLabel}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} action={action} className="space-y-3">
        {children}
        {result && !result.ok ? (
          <AdmissionsErrorState title="Could not save" description={result.message} />
        ) : null}
      </form>
    </AdmissionsModal>
  );
}

function HiddenLead({ institutionId, leadId }: { institutionId: string; leadId: string }) {
  return (
    <>
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="leadId" value={leadId} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Modals                                                                     */
/* -------------------------------------------------------------------------- */

function FollowupModal({
  institutionId,
  leadId,
  onSuccess,
  onClose,
}: {
  institutionId: string;
  leadId: string;
  onSuccess: (outcome: ActionOutcome) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"schedule" | "log">("schedule");
  const [followUpType, setFollowUpType] = useState<string>("CALL");
  const [dueAt, setDueAt] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [summary, setSummary] = useState("");
  const [outcome, setOutcome] = useState("");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");

  return (
    <ActionModal
      title="Add Follow-up"
      description="Schedule an upcoming follow-up, or log an interaction that already happened."
      submitLabel={mode === "schedule" ? "Schedule follow-up" : "Add follow-up"}
      pendingLabel={mode === "schedule" ? "Scheduling…" : "Saving…"}
      submit={(formData) =>
        mode === "schedule"
          ? createScheduledFollowupAction(formData)
          : addLeadFollowupAction(formData)
      }
      onSuccess={onSuccess}
      onClose={onClose}
    >
      <div className="inline-flex rounded-lg border border-[var(--issm-line)] p-0.5" role="group">
        <Chip active={mode === "schedule"} onClick={() => setMode("schedule")}>
          Schedule
        </Chip>
        <Chip active={mode === "log"} onClick={() => setMode("log")}>
          Log past interaction
        </Chip>
      </div>
      <HiddenLead institutionId={institutionId} leadId={leadId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <AdmissionsField id="crm-fu-type" label="Type" required>
          <select
            id="crm-fu-type"
            name="followUpType"
            required
            value={followUpType}
            onChange={(event) => setFollowUpType(event.target.value)}
            className={admissionsControlClassName}
          >
            {ADMISSION_LEAD_FOLLOWUP_TYPES.map((type) => (
              <option key={type} value={type}>
                {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </AdmissionsField>
        {mode === "schedule" ? (
          <AdmissionsField id="crm-fu-due" label="Due" required>
            <Input
              id="crm-fu-due"
              name="dueAt"
              type="datetime-local"
              required
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
            />
          </AdmissionsField>
        ) : (
          <AdmissionsField id="crm-fu-occurred" label="Occurred at">
            <Input
              id="crm-fu-occurred"
              name="occurredAt"
              type="datetime-local"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
            />
          </AdmissionsField>
        )}
        <AdmissionsField id="crm-fu-summary" label="Summary" required className="sm:col-span-2">
          <Input
            id="crm-fu-summary"
            name="summary"
            required
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
          />
        </AdmissionsField>
        {mode === "log" ? (
          <>
            <AdmissionsField id="crm-fu-outcome" label="Outcome">
              <Input
                id="crm-fu-outcome"
                name="outcome"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value)}
              />
            </AdmissionsField>
            <AdmissionsField id="crm-fu-next" label="Next follow-up">
              <Input
                id="crm-fu-next"
                name="nextFollowUpAt"
                type="datetime-local"
                value={nextFollowUpAt}
                onChange={(event) => setNextFollowUpAt(event.target.value)}
              />
            </AdmissionsField>
          </>
        ) : null}
      </div>
    </ActionModal>
  );
}

/**
 * Notes save atomically via addLeadNoteAction so notes work on active and terminal
 * leads without duplicating timeline events or dropping activity entries.
 */
function NoteModal({
  institutionId,
  leadId,
  onSuccess,
  onClose,
}: {
  institutionId: string;
  leadId: string;
  onSuccess: (outcome: ActionOutcome) => void;
  onClose: () => void;
}) {
  const [noteText, setNoteText] = useState("");
  return (
    <ActionModal
      title="Add Note"
      description="Record an internal note on this lead's activity timeline."
      submitLabel="Save note"
      pendingLabel="Saving…"
      size="sm"
      submit={(formData) => {
        const text = String(formData.get("note") ?? "").trim();
        const payload = new FormData();
        payload.set("institutionId", institutionId);
        payload.set("leadId", leadId);
        payload.set("note", text);
        payload.set("clientManaged", "true");
        const reqId = String(formData.get("clientRequestId") ?? "").trim();
        if (reqId) payload.set("clientRequestId", reqId);
        return addLeadNoteAction(payload);
      }}
      onSuccess={onSuccess}
      onClose={onClose}
    >
      <AdmissionsField id="crm-note" label="Note" required>
        <textarea
          id="crm-note"
          name="note"
          rows={4}
          required
          maxLength={2000}
          value={noteText}
          onChange={(event) => setNoteText(event.target.value)}
          className={admissionsTextareaClassName}
          placeholder="What should the team know?"
        />
      </AdmissionsField>
    </ActionModal>
  );
}

const CALL_OUTCOME_FORM_OPTIONS = [
  { value: "CONNECTED", label: "Connected" },
  { value: "NO_ANSWER", label: "No Answer" },
  { value: "BUSY", label: "Busy" },
  { value: "CALLBACK_REQUESTED", label: "Call Back Requested" },
  { value: "WRONG_NUMBER", label: "Wrong Number" },
  { value: "OTHER", label: "Other" },
] as const;

function mapCallOutcomeFormValue(value: string): {
  outcome: (typeof ADMISSION_LEAD_CALL_OUTCOMES)[number];
  remarksPrefix: string | null;
} {
  if (value === "WRONG_NUMBER") return { outcome: "ATTEMPTED", remarksPrefix: "Wrong number." };
  if (value === "OTHER") return { outcome: "ATTEMPTED", remarksPrefix: null };
  if ((ADMISSION_LEAD_CALL_OUTCOMES as readonly string[]).includes(value)) {
    return {
      outcome: value as (typeof ADMISSION_LEAD_CALL_OUTCOMES)[number],
      remarksPrefix: null,
    };
  }
  return { outcome: "ATTEMPTED", remarksPrefix: null };
}

function CallModal({
  institutionId,
  leadId,
  mobile,
  leadLabel,
  counselorName,
  onSuccess,
  onClose,
  onDialOpened,
}: {
  institutionId: string;
  leadId: string;
  mobile: string;
  leadLabel: string;
  counselorName: string;
  onSuccess: (outcome: ActionOutcome) => void;
  onClose: () => void;
  onDialOpened?: () => void;
}) {
  const dialHref = admissionsTelHref(mobile);
  const [outcomeUi, setOutcomeUi] = useState<string>("CONNECTED");
  const [durationSeconds, setDurationSeconds] = useState("");
  const [remarksText, setRemarksText] = useState("");
  const [followupDueAt, setFollowupDueAt] = useState("");
  const [promptReturn, setPromptReturn] = useState(false);

  useEffect(() => {
    if (!promptReturn) return;
    function onVisible() {
      if (document.visibilityState === "visible") setPromptReturn(true);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [promptReturn]);

  return (
    <ActionModal
      title="Record Call Outcome"
      submitLabel="Save"
      pendingLabel="Saving…"
      submit={(formData) => {
        const mapped = mapCallOutcomeFormValue(String(formData.get("outcomeUi") ?? "OTHER"));
        const remarks = String(formData.get("remarks") ?? "").trim();
        const dueAt = String(formData.get("followupDueAt") ?? "").trim();
        const duration = String(formData.get("durationSeconds") ?? "").trim();
        const reqId = String(formData.get("clientRequestId") ?? "").trim();
        const payload = new FormData();
        payload.set("institutionId", institutionId);
        payload.set("leadId", leadId);
        payload.set("outcome", mapped.outcome);
        payload.set("clientManaged", "true");
        if (reqId) payload.set("clientRequestId", reqId);
        if (duration) payload.set("durationSeconds", duration);
        if (mapped.remarksPrefix) {
          payload.set(
            "remarks",
            remarks ? `${mapped.remarksPrefix} ${remarks}` : mapped.remarksPrefix,
          );
        } else if (remarks) {
          payload.set("remarks", remarks);
        }
        if (dueAt) {
          payload.set("followupDueAt", dueAt);
          payload.set("createFollowupAfterCall", "true");
          payload.set(
            "followupSummary",
            String(formData.get("followupSummary") ?? "").trim() ||
              `Follow-up after call · ${leadLabel}`,
          );
        }
        return logCallAction(payload);
      }}
      onSuccess={onSuccess}
      onClose={onClose}
    >
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <div className="min-w-0">
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Lead</p>
          <p className="m-0 break-words font-semibold">{leadLabel}</p>
        </div>
        <div className="min-w-0">
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Counselor</p>
          <p className="m-0 break-words font-semibold">{counselorName || "You"}</p>
        </div>
      </div>
      {dialHref ? (
        <a
          href={dialHref}
          onClick={() => {
            onDialOpened?.();
            setPromptReturn(true);
          }}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 text-sm font-semibold text-[var(--issm-navy)] no-underline sm:w-auto"
        >
          <Phone className="h-4 w-4" aria-hidden />
          Call {mobile}
        </a>
      ) : (
        <p className="m-0 text-sm text-[var(--issm-muted)]">No dialable mobile on this lead.</p>
      )}
      {promptReturn ? (
        <p className="m-0 rounded-md bg-[var(--issm-brand-soft)] px-3 py-2 text-xs text-[var(--issm-ink)]" role="status">
          Dialer opened. Record the outcome below when you return — the call is not marked connected automatically.
        </p>
      ) : null}
      <input type="hidden" name="outcomeUi" value={outcomeUi} />
      <div className="grid gap-3 sm:grid-cols-2">
        <AdmissionsField id="crm-call-outcome" label="Outcome" required>
          <select
            id="crm-call-outcome"
            required
            value={outcomeUi}
            onChange={(event) => setOutcomeUi(event.target.value)}
            className={admissionsControlClassName}
          >
            {CALL_OUTCOME_FORM_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </AdmissionsField>
        <AdmissionsField id="crm-call-duration" label="Duration (seconds)">
          <Input
            id="crm-call-duration"
            name="durationSeconds"
            type="number"
            min={0}
            max={86400}
            value={durationSeconds}
            onChange={(event) => setDurationSeconds(event.target.value)}
            placeholder="Optional"
          />
        </AdmissionsField>
        <AdmissionsField id="crm-call-remarks" label="Remarks" className="sm:col-span-2">
          <textarea
            id="crm-call-remarks"
            name="remarks"
            rows={3}
            maxLength={1000}
            value={remarksText}
            onChange={(event) => setRemarksText(event.target.value)}
            className={admissionsTextareaClassName}
            placeholder="Counselor notes from this call"
          />
        </AdmissionsField>
        <AdmissionsField
          id="crm-call-callback-due"
          label="Next follow-up (optional)"
          className="sm:col-span-2"
          help={
            outcomeUi === "CALLBACK_REQUESTED"
              ? "Required for Call Back Requested"
              : "Creates one scheduled follow-up for My Work"
          }
        >
          <Input
            id="crm-call-callback-due"
            name="followupDueAt"
            type="datetime-local"
            required={outcomeUi === "CALLBACK_REQUESTED"}
            value={followupDueAt}
            onChange={(event) => setFollowupDueAt(event.target.value)}
          />
        </AdmissionsField>
        <input type="hidden" name="followupSummary" value={`Follow-up after call · ${leadLabel}`} />
      </div>
    </ActionModal>
  );
}

function TaskModal({
  institutionId,
  leadId,
  staffOptions,
  canManageLeadOps,
  onSuccess,
  onClose,
}: {
  institutionId: string;
  leadId: string;
  staffOptions: StaffOption[];
  canManageLeadOps: boolean;
  onSuccess: (outcome: ActionOutcome) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignedToUserId, setAssignedToUserId] = useState("");
  const [dueAt, setDueAt] = useState("");

  return (
    <ActionModal
      title="Create Task"
      description="Lightweight follow-through task tied to this lead."
      submitLabel="Create task"
      pendingLabel="Creating…"
      submit={createCrmTaskAction}
      onSuccess={onSuccess}
      onClose={onClose}
    >
      <HiddenLead institutionId={institutionId} leadId={leadId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <AdmissionsField id="crm-task-title" label="Title" required className="sm:col-span-2">
          <Input
            id="crm-task-title"
            name="title"
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </AdmissionsField>
        <AdmissionsField id="crm-task-desc" label="Description" className="sm:col-span-2">
          <Input
            id="crm-task-desc"
            name="description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </AdmissionsField>
        <AdmissionsField id="crm-task-assignee" label="Assign to">
          <select
            id="crm-task-assignee"
            name="assignedToUserId"
            value={assignedToUserId}
            onChange={(event) => setAssignedToUserId(event.target.value)}
            className={admissionsControlClassName}
          >
            <option value="">Myself</option>
            {canManageLeadOps
              ? staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))
              : null}
          </select>
        </AdmissionsField>
        <AdmissionsField id="crm-task-due" label="Due">
          <Input
            id="crm-task-due"
            name="dueAt"
            type="datetime-local"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
          />
        </AdmissionsField>
      </div>
    </ActionModal>
  );
}

function StatusModal({
  institutionId,
  leadId,
  current,
  allowed,
  onSuccess,
  onClose,
}: {
  institutionId: string;
  leadId: string;
  current: AdmissionLeadStatus;
  allowed: readonly AdmissionLeadStatus[];
  onSuccess: (outcome: ActionOutcome) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState("");

  return (
    <ActionModal
      title="Change Status"
      description={`Current status: ${ADMISSION_LEAD_STATUS_LABELS[current]}`}
      submitLabel="Update status"
      pendingLabel="Updating…"
      size="sm"
      submit={changeLeadStatusAction}
      onSuccess={onSuccess}
      onClose={onClose}
    >
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="id" value={leadId} />
      <AdmissionsField id="crm-status" label="New status" required>
        <select
          id="crm-status"
          name="status"
          required
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className={admissionsControlClassName}
        >
          <option value="" disabled>
            Select status
          </option>
          {allowed.map((option) => (
            <option key={option} value={option}>
              {ADMISSION_LEAD_STATUS_LABELS[option]}
            </option>
          ))}
        </select>
      </AdmissionsField>
    </ActionModal>
  );
}

function ConvertModal({
  lead,
  institutionId,
  openOfferings,
  offeringUniversities,
  matchingApplicants,
  onClose,
}: {
  lead: AdmissionLeadListItem;
  institutionId: string;
  openOfferings: OfferingOption[];
  offeringUniversities: OfferingUniversityOption[];
  matchingApplicants: AdmissionApplicant[];
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"EXISTING" | "NEW">(
    matchingApplicants.length > 0 ? "EXISTING" : "NEW",
  );
  const initialOfferingId =
    lead.admission_program_offering_id &&
    openOfferings.some((row) => row.id === lead.admission_program_offering_id)
      ? lead.admission_program_offering_id
      : "";
  const [offeringId, setOfferingId] = useState(initialOfferingId);
  const [awardingUniversityId, setAwardingUniversityId] = useState("");
  const [newApplicantEmail, setNewApplicantEmail] = useState(lead.email ?? "");

  const universityOptions = useMemo(
    () => offeringUniversities.filter((row) => row.offeringId === offeringId),
    [offeringId, offeringUniversities],
  );
  const resolvedUniversityId =
    universityOptions.length === 1
      ? universityOptions[0].awardingUniversityId
      : universityOptions.some((row) => row.awardingUniversityId === awardingUniversityId)
        ? awardingUniversityId
        : "";

  const selectedOffering = openOfferings.find((row) => row.id === offeringId) ?? null;
  const selectedUniversity =
    universityOptions.find((row) => row.awardingUniversityId === resolvedUniversityId) ?? null;
  const universityConfigError =
    Boolean(offeringId) && universityOptions.length === 0
      ? "No awarding university is configured for this programme offering."
      : null;
  const emailMissing = mode === "NEW" && newApplicantEmail.trim().length === 0;
  const convertBlocked =
    openOfferings.length === 0 ||
    !offeringId ||
    Boolean(universityConfigError) ||
    emailMissing ||
    (mode === "EXISTING" && matchingApplicants.length === 0);
  const convertBlockReason =
    openOfferings.length === 0
      ? "No OPEN programme offerings are available. Open an offering in Admissions Setup first."
      : !offeringId
        ? "Select a programme offering to continue."
        : universityConfigError
          ? universityConfigError
          : emailMissing
              ? "Email is required to create a new applicant."
              : mode === "EXISTING" && matchingApplicants.length === 0
                ? "No matching applicant found. Switch to Create new applicant."
                : null;

  return (
    <ActionModal
      title="Convert to application"
      description="Search-first applicant reuse, then create a draft application against an OPEN offering."
      submitLabel="Convert lead"
      pendingLabel="Converting…"
      size="lg"
      clientManaged={false}
      submit={convertLeadAction}
      onClose={onClose}
      submitDisabled={convertBlocked}
    >
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === "EXISTING" ? "default" : "outline"}
          onClick={() => setMode("EXISTING")}
        >
          Use existing applicant
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "NEW" ? "default" : "outline"}
          onClick={() => setMode("NEW")}
        >
          Create new applicant
        </Button>
      </div>
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="leadId" value={lead.id} />
      <input type="hidden" name="mode" value={mode} />
      <div className="grid gap-3 sm:grid-cols-2">
        <AdmissionsField
          id="crm-convert-offering"
          label="Programme offering"
          required
          className="sm:col-span-2"
        >
          <select
            id="crm-convert-offering"
            name="admissionProgramOfferingId"
            required
            value={offeringId}
            onChange={(event) => {
              setOfferingId(event.target.value);
              setAwardingUniversityId("");
            }}
            className={admissionsControlClassName}
          >
            <option value="" disabled>
              Select OPEN offering
            </option>
            {openOfferings.map((offering) => (
              <option key={offering.id} value={offering.id}>
                {offering.label}
              </option>
            ))}
          </select>
        </AdmissionsField>

        <AdmissionsField
          id="crm-convert-university"
          label="Awarding University"
          className="sm:col-span-2"
        >
          {universityConfigError ? (
            <div className="space-y-2" role="alert">
              <p className="m-0 text-sm text-amber-800">{universityConfigError}</p>
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                Map an ACTIVE awarding university to this offering in{" "}
                <Link href="/admissions/settings" className="font-semibold text-[var(--issm-brand)]">
                  Admissions Setup
                </Link>
                , then reopen convert.
              </p>
            </div>
          ) : !offeringId ? (
            <p className="m-0 text-sm text-[var(--issm-muted)]">
              Select a programme offering to choose the awarding university.
            </p>
          ) : universityOptions.length === 1 ? (
            <>
              <input type="hidden" name="awardingUniversityId" value={resolvedUniversityId} />
              <p className="m-0 rounded border border-[var(--issm-border)] bg-[var(--issm-bg)] px-3 py-2 text-sm font-medium">
                {universityOptions[0].name}
              </p>
            </>
          ) : (
            <select
              id="crm-convert-university"
              name="awardingUniversityId"
              value={resolvedUniversityId}
              onChange={(event) => setAwardingUniversityId(event.target.value)}
              className={admissionsControlClassName}
            >
              <option value="">
                Optional — assign at confirmation
              </option>
              {universityOptions.map((university) => (
                <option
                  key={university.awardingUniversityId}
                  value={university.awardingUniversityId}
                >
                  {university.name}
                </option>
              ))}
            </select>
          )}
        </AdmissionsField>

        {mode === "EXISTING" ? (
          <AdmissionsField
            id="crm-convert-applicant"
            label="Existing applicant"
            required
            className="sm:col-span-2"
          >
            <select
              id="crm-convert-applicant"
              name="applicantId"
              required
              defaultValue={matchingApplicants[0]?.id ?? ""}
              className={admissionsControlClassName}
            >
              <option value="" disabled>
                Select applicant
              </option>
              {matchingApplicants.map((applicant) => (
                <option key={applicant.id} value={applicant.id}>
                  {admissionLeadDisplayName(applicant)} · {applicant.mobile} · {applicant.email}
                </option>
              ))}
            </select>
            {matchingApplicants.length === 0 ? (
              <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
                No matching ACTIVE applicants found for this mobile/email. Create a new applicant
                instead.
              </p>
            ) : null}
          </AdmissionsField>
        ) : (
          <>
            <AdmissionsField id="crm-convert-first" label="First name" required>
              <Input id="crm-convert-first" name="firstName" defaultValue={lead.first_name} required />
            </AdmissionsField>
            <AdmissionsField id="crm-convert-middle" label="Middle name">
              <Input id="crm-convert-middle" name="middleName" defaultValue={lead.middle_name ?? ""} />
            </AdmissionsField>
            <AdmissionsField id="crm-convert-last" label="Last name" required>
              <Input id="crm-convert-last" name="lastName" defaultValue={lead.last_name} required />
            </AdmissionsField>
            <AdmissionsField id="crm-convert-mobile" label="Mobile" required>
              <Input id="crm-convert-mobile" name="mobile" defaultValue={lead.mobile} required />
            </AdmissionsField>
            <AdmissionsField id="crm-convert-email" label="Email" required>
              <Input
                id="crm-convert-email"
                name="email"
                type="email"
                value={newApplicantEmail}
                onChange={(event) => setNewApplicantEmail(event.target.value)}
                required
              />
            </AdmissionsField>
            <AdmissionsField id="crm-convert-alt" label="Alternate mobile">
              <Input
                id="crm-convert-alt"
                name="alternateMobile"
                defaultValue={lead.alternate_mobile ?? ""}
              />
            </AdmissionsField>
            <AdmissionsField id="crm-convert-dob" label="Date of birth">
              <Input id="crm-convert-dob" name="dateOfBirth" type="date" />
            </AdmissionsField>
          </>
        )}
      </div>

      {offeringId && selectedUniversity ? (
        <dl className="grid gap-2 rounded border border-[var(--issm-border)] bg-[var(--issm-bg)] p-3 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Lead / Applicant
            </dt>
            <dd className="m-0 font-medium">{admissionLeadDisplayName(lead)}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Programme / Offering
            </dt>
            <dd className="m-0 font-medium">{selectedOffering?.label ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Awarding University
            </dt>
            <dd className="m-0 font-medium">{selectedUniversity.name}</dd>
          </div>
        </dl>
      ) : null}

      {convertBlockReason ? (
        <p className="m-0 text-sm text-amber-800" role="status">
          {convertBlockReason}
        </p>
      ) : null}
    </ActionModal>
  );
}

function FollowupActionModal({
  intent,
  item,
  institutionId,
  leadId,
  onSuccess,
  onClose,
}: {
  intent: "complete" | "reschedule" | "cancel";
  item: AdmissionLeadFollowupRecord;
  institutionId: string;
  leadId: string;
  onSuccess: (outcome: ActionOutcome) => void;
  onClose: () => void;
}) {
  const [outcome, setOutcome] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [reason, setReason] = useState("");
  const title =
    intent === "complete"
      ? "Complete follow-up"
      : intent === "reschedule"
        ? "Reschedule follow-up"
        : "Cancel follow-up";
  return (
    <ActionModal
      title={title}
      description={`${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} · ${item.summary}`}
      submitLabel={intent === "complete" ? "Complete" : intent === "reschedule" ? "Reschedule" : "Cancel follow-up"}
      pendingLabel="Saving…"
      size="sm"
      submit={(formData) =>
        intent === "complete"
          ? completeFollowupAction(formData)
          : intent === "reschedule"
            ? rescheduleFollowupAction(formData)
            : cancelFollowupAction(formData)
      }
      onSuccess={onSuccess}
      onClose={onClose}
    >
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="intent" value={intent} />
      {intent !== "complete" ? (
        <input type="hidden" name="institutionId" value={institutionId} />
      ) : null}
      {intent === "complete" ? (
        <AdmissionsField id="crm-fua-outcome" label="Outcome">
          <Input
            id="crm-fua-outcome"
            name="outcome"
            placeholder="Outcome"
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
          />
        </AdmissionsField>
      ) : null}
      {intent === "reschedule" ? (
        <AdmissionsField id="crm-fua-due" label="New due date" required>
          <Input
            id="crm-fua-due"
            name="dueAt"
            type="datetime-local"
            required
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
          />
        </AdmissionsField>
      ) : null}
      {intent === "cancel" ? (
        <AdmissionsField id="crm-fua-reason" label="Cancel reason" required>
          <Input
            id="crm-fua-reason"
            name="reason"
            required
            placeholder="Cancel reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </AdmissionsField>
      ) : null}
    </ActionModal>
  );
}

function TaskRowActions({
  taskId,
  leadId,
  institutionId,
  onSuccess,
}: {
  taskId: string;
  leadId: string;
  institutionId: string;
  onSuccess: (delta?: CrmDeltaPayload) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { ask, report } = useGuardedMutation();

  async function run(intent: "complete" | "cancel") {
    if (pending) return;
    const accepted = await ask("UPDATE", {
      title: intent === "complete" ? "Complete this task?" : "Cancel this task?",
      message: "Are you sure you want to update this information?",
    });
    if (!accepted) return;
    const formData = new FormData();
    formData.set("id", taskId);
    formData.set("leadId", leadId);
    formData.set("intent", intent);
    formData.set("clientManaged", "true");
    if (intent === "cancel") formData.set("institutionId", institutionId);
    startTransition(async () => {
      try {
        const result =
          intent === "complete"
            ? await completeCrmTaskAction(formData)
            : await cancelCrmTaskAction(formData);
        if (result.ok) {
          setError(null);
          onSuccess(result.delta);
          report({ ok: true, message: intent === "complete" ? "Task completed." : "Task cancelled." });
        } else {
          setError(result.message);
          report({ ok: false, message: result.message });
        }
      } catch {
        const msg = "Unable to update task. Please retry.";
        setError(msg);
        report({ ok: false, message: msg });
      }
    });
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" disabled={pending} onClick={() => run("complete")}>
        Complete
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run("cancel")}>
        Cancel
      </Button>
      {error ? (
        <span className="text-xs text-red-700" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function PrimarySourceModal({
  leadId,
  institutionId,
  sources,
  currentSourceId,
  onClose,
}: {
  leadId: string;
  institutionId: string;
  sources: AdmissionLeadSourceOption[];
  currentSourceId: string;
  onClose: () => void;
}) {
  return (
    <ActionModal
      title="Change primary source"
      description="Updates list Source. Previous sources stay in Source Intelligence. Change is audited with your name and time."
      submitLabel="Update primary source"
      pendingLabel="Saving…"
      size="sm"
      clientManaged={false}
      refreshOnSuccess
      submit={changeLeadPrimarySourceAction}
      onClose={onClose}
    >
      <HiddenLead institutionId={institutionId} leadId={leadId} />
      <AdmissionsField id="newSourceId" label="New primary source" required>
        <select
          id="newSourceId"
          name="newSourceId"
          required
          className={admissionsControlClassName}
          defaultValue={currentSourceId}
        >
          <option value="" disabled>
            Select source
          </option>
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </AdmissionsField>
      <AdmissionsField id="reason" label="Reason" required>
        <Input
          id="reason"
          name="reason"
          required
          minLength={3}
          placeholder="Why is primary source changing?"
        />
      </AdmissionsField>
    </ActionModal>
  );
}

/* -------------------------------------------------------------------------- */
/* Main workspace                                                             */
/* -------------------------------------------------------------------------- */

export function LeadCrmWorkspace({
  lead: initialLead,
  followups: initialFollowups,
  calls: initialCalls,
  tasks: initialTasks,
  matchingApplicants,
  staffOptions,
  openOfferings,
  offeringUniversities = [],
  institutionId,
  canManageLeads,
  canManageApplications,
  canManageLeadOps = false,
  canAssignLeads = false,
  canSendStudentRecordEmail = false,
  canScheduleStudentRecordEmail = false,
  canWriteCustomEmailContent = false,
  institutionSenderLabel = "Institution admissions sender",
  canManageLeadSources = false,
  assignmentEvents = [],
  crmEvents: initialCrmEvents = [],
  intakeReceipts = [],
  sourceAttributions = [],
  primarySourceChanges = [],
  activeSources = [],
  communicationJobs = [],
  canViewCommunicationHistory = false,
  whatsappTemplates = [],
  whatsappConsentStatus = null,
  whatsappInboxSummary = null,
  roleLabel,
  timeZone = null,
  whatsAppProviderConfigured: _whatsAppProviderConfigured = false,
}: LeadCrmWorkspaceProps) {
  const router = useRouter();
  const [lead, setLead] = useState(initialLead);
  const [followups, setFollowups] = useState(initialFollowups);
  const [calls, setCalls] = useState(initialCalls);
  const [tasks, setTasks] = useState(initialTasks);
  const [crmEvents, setCrmEvents] = useState(initialCrmEvents);
  const [tab, setTab] = useState<CrmTab>("activity");
  const [modal, setModal] = useState<ModalState>(null);
  const [emailComposerOpen, setEmailComposerOpen] = useState(false);
  const [emailComposerKey, setEmailComposerKey] = useState(0);
  const [customEmailOpen, setCustomEmailOpen] = useState(false);
  const [whatsAppComposerOpen, setWhatsAppComposerOpen] = useState(false);
  const [templateWhatsAppOpen, setTemplateWhatsAppOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { report } = useGuardedMutation();
  // Keep 0 through hydration; set real clock after mount for overdue labels only.
  const [nowMs, setNowMs] = useState(0);

  // Activity filters
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [kindFilter, setKindFilter] = useState<ActivityKind[]>([]);
  const [visibleCount, setVisibleCount] = useState(ACTIVITY_PAGE_SIZE);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync client workspace state when navigation/props change
    setLead(initialLead);
    setFollowups(initialFollowups);
    setCalls(initialCalls);
    setTasks(initialTasks);
    setCrmEvents(initialCrmEvents);
  }, [initialLead, initialFollowups, initialCalls, initialTasks, initialCrmEvents]);

  function applyCrmDelta(delta?: CrmDeltaPayload) {
    if (!delta) return;
    if (delta.call) {
      setCalls((prev) => upsertById(prev, delta.call));
    }
    if (delta.followup) {
      setFollowups((prev) => upsertById(prev, delta.followup));
    }
    if (delta.createdFollowup) {
      setFollowups((prev) => upsertById(prev, delta.createdFollowup));
    }
    if (delta.createdOpenFollowup) {
      setFollowups((prev) => upsertById(prev, delta.createdOpenFollowup));
    }
    if (delta.task) {
      setTasks((prev) => upsertById(prev, delta.task));
    }
    if (delta.crmEvents && delta.crmEvents.length > 0) {
      setCrmEvents((prev) => mergeCrmEvents(prev, delta.crmEvents));
    }
    if (delta.leadStatus !== undefined || delta.nextFollowUpAt !== undefined) {
      setLead((prev) => ({
        ...prev,
        ...(delta.leadStatus !== undefined ? { status: delta.leadStatus } : {}),
        ...(delta.nextFollowUpAt !== undefined ? { next_follow_up_at: delta.nextFollowUpAt } : {}),
      }));
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot client clock; SSR/hydration must stay 0
    setNowMs(Date.now());
  }, []);

  const closeModal = () => setModal(null);

  const allowedStatuses = ADMISSION_LEAD_TRANSITIONS[lead.status] as readonly AdmissionLeadStatus[];
  const leadIsTerminal = ["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status);
  const canConvertLead =
    canManageLeads &&
    canManageApplications &&
    ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"].includes(lead.status);
  const canAddFollowup = canManageLeads && !leadIsTerminal;
  const canLogCall = canManageLeads;
  const canCreateTask = canManageLeads;
  const canChangeStatus =
    canManageLeads && lead.status !== "CONVERTED" && allowedStatuses.length > 0;
  const canAssign = Boolean(canAssignLeads) && lead.status !== "CONVERTED";

  const journey = leadListJourney(lead);
  const primaryAttribution = sourceAttributions.find((row) => row.is_primary);
  const primarySourceLabel =
    primaryAttribution?.source_name ?? admissionLeadSourceLabel(lead.source);
  const programmeLabel = lead.programme_code
    ? `${lead.programme_code} — ${lead.programme_name}`
    : "Undecided";
  const waHref = admissionsWhatsAppChatUrl(lead.mobile);
  const callHref = admissionsTelHref(lead.mobile);
  const hasEmail = Boolean(lead.email);
  const admissionJourneySteps = buildLeadAdmissionJourneySteps({
    hasLead: true,
    hasApplication: Boolean(lead.converted_application_id),
    status: lead.status,
  });
  const previousCounsellorHint = useMemo(
    () => extractLatestReassignmentHint(assignmentEvents),
    [assignmentEvents],
  );

  const openFollowups = useMemo(
    () =>
      followups
        .filter(isFollowupOpenDue)
        .sort((a, b) => new Date(a.due_at ?? 0).getTime() - new Date(b.due_at ?? 0).getTime()),
    [followups],
  );
  const historyFollowups = useMemo(() => followups.filter(isFollowupHistoryLog), [followups]);
  const openTasks = tasks.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS");
  const closedTasks = tasks.filter((t) => t.status === "COMPLETED" || t.status === "CANCELLED");

  const activityEntries = useMemo(
    () =>
      buildActivityEntries({
        assignmentEvents,
        followups,
        calls,
        tasks,
        crmEvents,
        sourceAttributions,
        communicationJobs,
        timeZone,
        intakeReceivedAt: lead.intake_received_at,
        leadCreatedAt: lead.created_at,
      }),
    [
      assignmentEvents,
      followups,
      calls,
      tasks,
      crmEvents,
      sourceAttributions,
      communicationJobs,
      timeZone,
      lead.intake_received_at,
      lead.created_at,
    ],
  );

  const filteredActivity = useMemo(() => {
    const { start, end } = resolveDateRange(datePreset, nowMs, customFrom, customTo);
    return activityEntries.filter((entry) => {
      if (kindFilter.length > 0 && !kindFilter.includes(entry.kind)) return false;
      const t = new Date(entry.time).getTime();
      if (start !== null && t < start) return false;
      if (end !== null && t > end) return false;
      return true;
    });
  }, [activityEntries, datePreset, customFrom, customTo, kindFilter, nowMs]);

  const visibleActivity: TimelineItem[] = filteredActivity
    .slice(0, visibleCount)
    .map(({ time: _time, kind: _kind, ...rest }) => rest);
  const hasActiveFilters = datePreset !== "all" || kindFilter.length > 0;

  function resetPaging() {
    setVisibleCount(ACTIVITY_PAGE_SIZE);
  }

  function toggleKind(kind: ActivityKind) {
    setKindFilter((current) =>
      current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind],
    );
    resetPaging();
  }

  function clearFilters() {
    setDatePreset("all");
    setCustomFrom("");
    setCustomTo("");
    setKindFilter([]);
    resetPaging();
  }

  // Deep links from the leads list (#lead-followups / #lead-calls / #lead-convert).
  useEffect(() => {
    const hash = window.location.hash;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot sync from URL hash after hydration
    if (hash === "#lead-followups") setTab("followups");
    else if (hash === "#lead-calls") setTab("calls");
    else if (hash === "#lead-convert") {
      setTab("application");
      // List/drawer "Convert" must open the modal, not only the Application tab.
      if (canConvertLead) setModal({ kind: "convert" });
    }
  }, [canConvertLead]);

  function logChannel(channel: "WHATSAPP" | "EMAIL" | "PHONE") {
    if (!canManageLeads) return;
    const formData = new FormData();
    formData.set("institutionId", institutionId);
    formData.set("leadId", lead.id);
    formData.set("channel", channel);
    formData.set("clientManaged", "true");
    formData.set("clientRequestId", createClientRequestId());
    void logLeadChannelInitiationAction(formData)
      .then((result) => {
        if (result.ok) {
          applyCrmDelta(result.delta);
        } else {
          report({ ok: false, message: result.message || "Could not record channel activity." });
        }
      })
      .catch(() => {
        report({ ok: false, message: "Could not record channel activity." });
      });
  }

  const nextFollowup = openFollowups[0] ?? null;
  const nextActionAt = nextFollowup?.due_at ?? lead.next_follow_up_at;
  const nextActionOverdue = nextActionAt ? new Date(nextActionAt).getTime() < nowMs : false;

  const moreItems: Array<{ key: string; label: string; onSelect?: () => void; href?: string }> = [];
  if (canLogCall) {
    moreItems.push({
      key: "log-call",
      label: "Log Call outcome",
      onSelect: () => setModal({ kind: "call" }),
    });
  }
  if (canCreateTask) {
    moreItems.push({ key: "task", label: "Create Task", onSelect: () => setModal({ kind: "task" }) });
  }
  if (canAssign) {
    moreItems.push({
      key: "assign",
      label: lead.assigned_to_user_id ? "Reassign owner" : "Assign owner",
      onSelect: () => setModal({ kind: "assign" }),
    });
  }
  if (canChangeStatus) {
    moreItems.push({
      key: "status",
      label: "Change status",
      onSelect: () => setModal({ kind: "status" }),
    });
  }
  if (canConvertLead) {
    moreItems.push({
      key: "convert",
      label: "Convert to application",
      onSelect: () => setModal({ kind: "convert" }),
    });
  }
  if (lead.converted_application_id) {
    moreItems.push({
      key: "open-application",
      label: "Open Application",
      href: `/admissions/applications/${lead.converted_application_id}`,
    });
  }
  if (canManageLeads && !lead.converted_application_id) {
    moreItems.push({
      key: "delete",
      label: "Delete",
      onSelect: () => setDeleteOpen(true),
    });
  }
  if (canManageLeadOps) {
    moreItems.push({
      key: "cloud-api",
      label: "Cloud API inbox",
      href: whatsappInboxSummary?.conversationId
        ? `/admissions/whatsapp?c=${whatsappInboxSummary.conversationId}`
        : "/admissions/whatsapp",
    });
  }
  if (canSendStudentRecordEmail && hasEmail) {
    moreItems.push({
      key: "email-template",
      label: "Email",
      onSelect: () => {
        setEmailComposerKey((value) => value + 1);
        setEmailComposerOpen(true);
      },
    });
  }
  if (canWriteCustomEmailContent) {
    moreItems.push({
      key: "email-custom",
      label: "Custom email",
      onSelect: () => setCustomEmailOpen(true),
    });
  }
  if (!canSendStudentRecordEmail && hasEmail) {
    moreItems.push({
      key: "open-email",
      label: "Open Email",
      href: `mailto:${lead.email}`,
    });
  }
  if (canManageLeads) {
    moreItems.push({
      key: "note",
      label: "Add Note",
      onSelect: () => setModal({ kind: "note" }),
    });
  }
  moreItems.push({
    key: "compose-whatsapp",
    label: "WhatsApp message",
    onSelect: () => setWhatsAppComposerOpen(true),
  });
  moreItems.push({ key: "work", label: "My Work", href: "/admissions/work" });
  moreItems.push({ key: "back", label: "Back to leads", href: "/admissions/leads" });

  const quickBtn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] border px-3 text-sm font-semibold no-underline transition-colors min-[1025px]:min-h-10";
  const quickBtnEnabled =
    "border-[var(--issm-line)] bg-[var(--issm-surface)] text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]";
  const quickBtnDisabled =
    "cursor-not-allowed border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-muted)] opacity-60";

  const sheetBtn =
    "flex min-h-[3.25rem] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold no-underline";
  const mobileDisplay = lead.mobile?.trim()
    ? lead.mobile
    : "Restricted / not available";
  const emailDisplay = lead.email?.trim()
    ? lead.email
    : "Restricted / not available";

  return (
    <div className="min-w-0 max-w-full space-y-5 overflow-x-hidden pb-[calc(7.25rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* ------------------------------------------------------------------ */}
      {/* Compact header                                                     */}
      {/* ------------------------------------------------------------------ */}
      <header className="min-w-0 overflow-hidden rounded-[14px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-[var(--issm-shadow-soft)] sm:p-5">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between lg:gap-5">
          <div className="min-w-0 flex-1 space-y-3">
            <div className="min-w-0 space-y-2">
              <h1 className="m-0 min-w-0 break-words text-xl font-bold tracking-tight text-[var(--issm-brand)] sm:text-2xl">
                {admissionLeadDisplayName(lead)}
              </h1>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span
                  className="inline-flex max-w-full items-center rounded-full border border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[var(--issm-brand-dark)]"
                  title="Lead ID"
                >
                  {lead.lead_number}
                </span>
                <AdmissionsStatusBadge
                  domain="lead"
                  value={lead.status}
                  tone={toneForLeadStatus(lead.status)}
                  className="rounded-full px-2.5 py-1"
                />
                {canChangeStatus ? (
                  <button
                    type="button"
                    className="min-h-8 cursor-pointer rounded-full px-2.5 text-xs font-semibold text-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]"
                    onClick={() => setModal({ kind: "status" })}
                  >
                    Change
                  </button>
                ) : null}
              </div>
            </div>
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--issm-ink)]">
              <span className="min-w-0 break-all font-semibold">{mobileDisplay}</span>
              <span className="text-[var(--issm-muted)]" aria-hidden>
                ·
              </span>
              <span className="min-w-0 break-all font-medium text-[var(--issm-muted)]">
                {emailDisplay}
              </span>
            </p>
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
              <MetaItem label="Owner">{lead.assigned_to_name ?? "Unassigned"}</MetaItem>
              <MetaItem label="Programme">{programmeLabel}</MetaItem>
              <MetaItem label="Primary source">{lead.source_vendor_label ?? primarySourceLabel}</MetaItem>
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
            {/* Desktop quick actions (mobile uses the sticky bottom bar) */}
            <div className="hidden flex-wrap items-center gap-2 lg:flex">
              {canLogCall ? (
                <button
                  type="button"
                  className={cn(quickBtn, quickBtnEnabled, "cursor-pointer")}
                  onClick={() => setModal({ kind: "call" })}
                  title="Dial and record call outcome"
                >
                  <Phone className="h-4 w-4" aria-hidden />
                  Call
                </button>
              ) : callHref ? (
                <a
                  href={callHref}
                  className={cn(quickBtn, quickBtnEnabled)}
                  onClick={() => logChannel("PHONE")}
                  title="Opens phone dialer only — not a completed call"
                >
                  <Phone className="h-4 w-4" aria-hidden />
                  Call
                </a>
              ) : (
                <span aria-disabled className={cn(quickBtn, quickBtnDisabled)}>
                  <Phone className="h-4 w-4" aria-hidden />
                  Call
                </span>
              )}
              {waHref ? (
                <button
                  type="button"
                  className={cn(quickBtn, quickBtnEnabled, "cursor-pointer")}
                  onClick={() => setWhatsAppComposerOpen(true)}
                  title="Compose a personal WhatsApp message"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  WhatsApp
                </button>
              ) : (
                <span aria-disabled className={cn(quickBtn, quickBtnDisabled)}>
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  WhatsApp
                </span>
              )}
              {canAddFollowup ? (
                <button
                  type="button"
                  className={cn(quickBtn, "cursor-pointer border-transparent bg-[var(--issm-brand)] text-white hover:opacity-90")}
                  onClick={() => setModal({ kind: "followup" })}
                >
                  <CalendarPlus className="h-4 w-4" aria-hidden />
                  Follow-up
                </button>
              ) : null}
            </div>
            <MoreMenu items={moreItems} />
          </div>
        </div>
      </header>

      {/* ------------------------------------------------------------------ */}
      {/* Status strip — Source / Next Action / Journey / Application         */}
      {/* ------------------------------------------------------------------ */}
      <div
        className="grid gap-4 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4 xl:gap-5"
        data-testid="lead-status-strip"
      >
        <SourceIntelligenceCard
          compact
          className="h-full rounded-[14px]"
          intelligence={buildSourceIntelligenceView({
            lead,
            attributions: sourceAttributions,
            intakeReceipts,
            primaryChanges: primarySourceChanges,
            closingSourceLabel:
              sourceAttributions.find((row) => row.source_id === lead.closing_source_id)
                ?.source_name ??
              (lead.closing_source_id
                ? (activeSources.find((row) => row.id === lead.closing_source_id)?.name ?? null)
                : null),
          })}
          historySources={
            sourceAttributions
              .map((row) => {
                const match = activeSources.find((source) => source.id === row.source_id);
                return match
                  ? match
                  : row.source_id && row.source_name
                    ? {
                        id: row.source_id,
                        code: row.source_code ?? row.source_id,
                        name: row.source_name,
                        category: "OTHER",
                        is_active: true,
                      }
                    : null;
              })
              .filter(Boolean) as AdmissionLeadSourceOption[]
          }
          canManageClosing={canManageLeadSources}
          canChangePrimary={canManageLeadSources}
          institutionId={institutionId}
          sourceOptions={activeSources}
          currentPrimarySourceId={
            lead.primary_source_id ??
            sourceAttributions.find((row) => row.is_primary)?.source_id ??
            ""
          }
          showLeadLink={false}
          timeZone={timeZone}
        />

        <AdmissionsSectionCard title="Next Action" className="h-full rounded-[14px]">
          {nextActionAt ? (
            <div className="space-y-2">
              <AdmissionsStatusBadge
                label={nextActionOverdue ? "Overdue" : "Upcoming"}
                tone={nextActionOverdue ? "danger" : "warning"}
              />
              <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
                {nextFollowup
                  ? `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[nextFollowup.follow_up_type]} · ${nextFollowup.summary}`
                  : "Follow-up planned"}
              </p>
              <p
                className={cn(
                  "m-0 text-sm",
                  nextActionOverdue
                    ? "font-semibold text-[var(--issm-danger)]"
                    : "text-[var(--issm-muted)]",
                )}
              >
                {nextActionOverdue ? "Overdue · " : "Due "}
                {formatDateTime(nextActionAt, timeZone)}
              </p>
              {nextFollowup?.assigned_to_name ? (
                <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                  Owner: {nextFollowup.assigned_to_name}
                </p>
              ) : lead.assigned_to_name ? (
                <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                  Lead owner: {lead.assigned_to_name}
                </p>
              ) : null}
              {canAddFollowup ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-10"
                  onClick={() => setModal({ kind: "followup" })}
                >
                  Add Follow-up
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="m-0 text-sm text-[var(--issm-muted)]">No follow-up scheduled.</p>
              {canAddFollowup ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-10"
                  onClick={() => setModal({ kind: "followup" })}
                >
                  Add Follow-up
                </Button>
              ) : null}
            </div>
          )}
        </AdmissionsSectionCard>

        <LeadAdmissionJourneyPreview
          className="h-full rounded-[14px]"
          steps={admissionJourneySteps}
          previousCounsellorHint={previousCounsellorHint}
          timeZone={timeZone}
          applicationHref={
            lead.converted_application_id
              ? `/admissions/applications/${lead.converted_application_id}`
              : null
          }
          canConvert={canConvertLead}
          onConvert={() => setModal({ kind: "convert" })}
        />

        <AdmissionsSectionCard title="Application" className="h-full rounded-[14px]">
          <dl className="m-0 divide-y divide-[var(--issm-line)]">
            <InfoRow
              label="Application"
              value={
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  <AdmissionsStatusBadge
                    label={journey.label}
                    tone={journey.label === "Not Applied" ? "neutral" : "success"}
                  />
                  {lead.converted_application_id ? (
                    <Link
                      href={`/admissions/applications/${lead.converted_application_id}`}
                      className="text-sm font-semibold text-[var(--issm-brand)]"
                    >
                      Open
                    </Link>
                  ) : canConvertLead ? (
                    <button
                      type="button"
                      className="min-h-8 cursor-pointer text-sm font-semibold text-[var(--issm-brand)]"
                      onClick={() => setModal({ kind: "convert" })}
                    >
                      Convert
                    </button>
                  ) : null}
                </span>
              }
            />
            <InfoRow
              label="Admission Outcome"
              value={
                <AdmissionsStatusBadge
                  label={lead.status === "CONVERTED" ? "Confirmed" : "Not Confirmed"}
                  tone={lead.status === "CONVERTED" ? "success" : "neutral"}
                />
              }
            />
          </dl>
        </AdmissionsSectionCard>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Two-column layout                                                  */}
      {/* ------------------------------------------------------------------ */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* ---------------------------- CRM tabs --------------------------- */}
        <div className="order-2 space-y-4 lg:order-1 lg:col-span-8">
          <section className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow-soft)]">
            <div
              role="tablist"
              aria-label="Lead CRM"
              className="flex gap-1 overflow-x-auto border-b border-[var(--issm-line)] px-2 pt-2"
            >
              {CRM_TABS.map((item) => {
                const selected = tab === item.id;
                const count =
                  item.id === "followups"
                    ? openFollowups.length
                    : item.id === "calls"
                      ? calls.length
                      : item.id === "tasks"
                        ? openTasks.length
                        : null;
                return (
                  <button
                    key={item.id}
                    id={`lead-tab-${item.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls={`lead-panel-${item.id}`}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 text-sm font-semibold transition-colors",
                      selected
                        ? "border-[var(--issm-brand)] text-[var(--issm-brand)]"
                        : "border-transparent text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                    )}
                  >
                    {item.label}
                    {count ? (
                      <span className="rounded-full bg-[var(--issm-bg)] px-1.5 text-[11px] text-[var(--issm-muted)]">
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              id={`lead-panel-${tab}`}
              aria-labelledby={`lead-tab-${tab}`}
              className="p-4"
            >
              {/* ------------------------- Activity ------------------------- */}
              {tab === "activity" ? (
                <div className="space-y-4">
                  <TabHeading title="Activity timeline" />
                  <div className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/30 p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div
                        className="inline-flex max-w-full flex-wrap rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-0.5"
                        role="group"
                        aria-label="Date range"
                      >
                        {DATE_PRESETS.map((preset) => (
                          <Chip
                            key={preset.id}
                            active={datePreset === preset.id}
                            onClick={() => {
                              setDatePreset(preset.id);
                              resetPaging();
                            }}
                          >
                            {preset.label}
                          </Chip>
                        ))}
                      </div>
                      {hasActiveFilters ? (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="min-h-8 shrink-0 cursor-pointer self-start px-1 text-xs font-semibold text-[var(--issm-brand)] underline-offset-2 hover:underline sm:self-center"
                        >
                          Clear filters
                        </button>
                      ) : null}
                    </div>
                    {datePreset === "custom" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          aria-label="From date"
                          type="date"
                          value={customFrom}
                          onChange={(event) => {
                            setCustomFrom(event.target.value);
                            resetPaging();
                          }}
                          className="h-8 w-auto"
                        />
                        <span className="text-xs text-[var(--issm-muted)]">to</span>
                        <Input
                          aria-label="To date"
                          type="date"
                          value={customTo}
                          onChange={(event) => {
                            setCustomTo(event.target.value);
                            resetPaging();
                          }}
                          className="h-8 w-auto"
                        />
                      </div>
                    ) : null}
                    <div className="space-y-1.5 border-t border-[var(--issm-line)] pt-3">
                      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                        Activity type
                      </p>
                      <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Activity type"
                      >
                        {ACTIVITY_KINDS.map((kind) => (
                          <ActivityFilterToggle
                            key={kind}
                            active={kindFilter.includes(kind)}
                            onClick={() => toggleKind(kind)}
                          >
                            {ACTIVITY_KIND_LABELS[kind]}
                          </ActivityFilterToggle>
                        ))}
                      </div>
                    </div>
                  </div>
                  <AdmissionsTimeline
                    items={visibleActivity}
                    empty={
                      hasActiveFilters
                        ? "No activity matches these filters."
                        : "No activity recorded yet."
                    }
                  />
                  {filteredActivity.length > visibleCount ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[var(--issm-muted)]">
                        Showing {visibleCount} of {filteredActivity.length}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setVisibleCount((count) => count + ACTIVITY_PAGE_SIZE)}
                      >
                        Load more
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* ------------------------ Follow-ups ------------------------ */}
              {tab === "followups" ? (
                <div id="lead-followups" className="space-y-5">
                  <TabHeading
                    title="Follow-ups"
                    description="Scheduled follow-ups (with due dates) and the historical interaction log."
                    action={
                      canAddFollowup ? (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-10"
                          onClick={() => setModal({ kind: "followup" })}
                        >
                          Add Follow-up
                        </Button>
                      ) : null
                    }
                  />
                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                      Scheduled
                    </h4>
                    {openFollowups.length === 0 ? (
                      <ListEmpty>No scheduled follow-ups.</ListEmpty>
                    ) : (
                      <ul className="m-0 space-y-2 p-0">
                        {openFollowups.map((item) => (
                          <RowCard key={item.id}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="m-0 font-semibold">
                                {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} ·{" "}
                                {item.summary}
                              </p>
                              <AdmissionsStatusBadge
                                label={ADMISSION_LEAD_FOLLOWUP_STATUS_LABELS[item.status]}
                                tone="info"
                              />
                            </div>
                            <p className="m-0 text-[var(--issm-muted)]">
                              Due: {formatDateTime(item.due_at, timeZone)}
                            </p>
                            {canManageLeads ? (
                              <div className="mt-2 flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() =>
                                    setModal({ kind: "followup-action", intent: "complete", item })
                                  }
                                >
                                  Complete
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setModal({ kind: "followup-action", intent: "reschedule", item })
                                  }
                                >
                                  Reschedule
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setModal({ kind: "followup-action", intent: "cancel", item })
                                  }
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : null}
                          </RowCard>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                      History log
                    </h4>
                    {historyFollowups.length === 0 ? (
                      <ListEmpty>No follow-up history yet.</ListEmpty>
                    ) : (
                      <ul className="m-0 space-y-2 p-0">
                        {historyFollowups.map((item) => (
                          <RowCard key={item.id}>
                            <p className="m-0 font-semibold">
                              {formatDateTime(item.occurred_at, timeZone)} ·{" "}
                              {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]}
                            </p>
                            <p className="m-0">{item.summary}</p>
                            {item.outcome ? (
                              <p className="m-0 text-[var(--issm-muted)]">Outcome: {item.outcome}</p>
                            ) : null}
                            {item.next_follow_up_at ? (
                              <p className="m-0 text-[var(--issm-muted)]">
                                Next: {formatDateTime(item.next_follow_up_at, timeZone)}
                              </p>
                            ) : null}
                            {item.created_by_name ? (
                              <p className="m-0 text-xs text-[var(--issm-muted)]">
                                By {item.created_by_name}
                              </p>
                            ) : null}
                          </RowCard>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : null}

              {/* -------------------------- Calls --------------------------- */}
              {tab === "calls" ? (
                <div id="lead-calls" className="space-y-3">
                  <TabHeading
                    title="Calls"
                    description="Call outcomes for this lead. No telephony integration."
                    action={
                      canLogCall ? (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-10"
                          onClick={() => setModal({ kind: "call" })}
                        >
                          Log Call
                        </Button>
                      ) : null
                    }
                  />
                  {calls.length === 0 ? (
                    <ListEmpty>No calls logged yet.</ListEmpty>
                  ) : (
                    <ul className="m-0 space-y-2 p-0">
                      {calls.map((call) => (
                        <RowCard key={call.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="m-0 font-semibold">
                              {formatDateTime(call.called_at, timeZone)} ·{" "}
                              {ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}
                            </p>
                            {call.duration_seconds != null ? (
                              <span className="text-xs text-[var(--issm-muted)]">
                                {call.duration_seconds}s
                              </span>
                            ) : null}
                          </div>
                          {call.remarks ? <p className="m-0">{call.remarks}</p> : null}
                          {call.staff_name ? (
                            <p className="m-0 text-xs text-[var(--issm-muted)]">
                              By {call.staff_name}
                            </p>
                          ) : null}
                        </RowCard>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              {/* -------------------------- Tasks --------------------------- */}
              {tab === "tasks" ? (
                <div id="lead-tasks" className="space-y-3">
                  <TabHeading
                    title="Tasks"
                    description="Lightweight follow-through tasks tied to this lead."
                    action={
                      canCreateTask ? (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-10"
                          onClick={() => setModal({ kind: "task" })}
                        >
                          Create Task
                        </Button>
                      ) : null
                    }
                  />
                  {openTasks.length === 0 && closedTasks.length === 0 ? (
                    <ListEmpty>No tasks yet.</ListEmpty>
                  ) : (
                    <ul className="m-0 space-y-2 p-0">
                      {[...openTasks, ...closedTasks].map((task) => (
                        <RowCard key={task.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="m-0 font-semibold">{task.title}</p>
                            <AdmissionsStatusBadge
                              label={ADMISSION_CRM_TASK_STATUS_LABELS[task.status]}
                              tone={
                                task.status === "COMPLETED"
                                  ? "success"
                                  : task.status === "CANCELLED"
                                    ? "danger"
                                    : "info"
                              }
                            />
                          </div>
                          {task.description ? <p className="m-0">{task.description}</p> : null}
                          <p className="m-0 text-[var(--issm-muted)]">
                            Owner: {task.assigned_to_name ?? "—"} · Due: {formatDateTime(task.due_at, timeZone)}
                          </p>
                          {(task.status === "OPEN" || task.status === "IN_PROGRESS") &&
                          canManageLeads ? (
                            <TaskRowActions
                              taskId={task.id}
                              leadId={lead.id}
                              institutionId={institutionId}
                              onSuccess={applyCrmDelta}
                            />
                          ) : null}
                        </RowCard>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              {/* ----------------------- Application ------------------------ */}
              {tab === "application" ? (
                <div id="lead-convert" className="space-y-3">
                  <TabHeading
                    title="Application"
                    description="Admission journey after this lead applies."
                  />
                  {lead.converted_application_id ? (
                    <div className="space-y-4 rounded-lg border border-[var(--issm-line)] p-4">
                      <ol className="m-0 flex flex-wrap gap-2 p-0">
                        {[
                          { label: "Lead", done: true },
                          { label: "Applicant created", done: Boolean(lead.converted_applicant_id) },
                          {
                            label: "Application started",
                            done: Boolean(lead.converted_application_id),
                          },
                          {
                            label: "Application submitted",
                            done: lead.linked_application_status === "SUBMITTED",
                          },
                          {
                            label: "Converted",
                            done: lead.status === "CONVERTED",
                          },
                        ].map((step) => (
                          <li
                            key={step.label}
                            className={cn(
                              "list-none rounded-full border px-3 py-1 text-xs font-semibold",
                              step.done
                                ? "border-[var(--issm-green)]/40 bg-[var(--issm-green)]/10 text-[var(--issm-green)]"
                                : "border-[var(--issm-line)] text-[var(--issm-muted)]",
                            )}
                          >
                            {step.label}
                          </li>
                        ))}
                      </ol>
                      <p className="m-0 text-sm text-[var(--issm-muted)]">
                        {lead.converted_at
                          ? `Converted ${formatDateTime(lead.converted_at, timeZone)}.`
                          : "An application is linked to this lead."}{" "}
                        Detailed stages live in the application workspace.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button asChild className="min-h-10">
                          <Link href={`/admissions/applications/${lead.converted_application_id}`}>
                            Open Application
                          </Link>
                        </Button>
                        {lead.converted_applicant_id ? (
                          <Button asChild variant="outline" className="min-h-10">
                            <Link href={`/admissions/applicants/${lead.converted_applicant_id}`}>
                              Open applicant
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-lg border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <AdmissionsStatusBadge label="Not Applied" tone="neutral" />
                        <span className="text-sm text-[var(--issm-muted)]">
                          No application has been created for this lead yet.
                        </span>
                      </div>
                      {canConvertLead ? (
                        <Button
                          type="button"
                          className="min-h-10"
                          onClick={() => setModal({ kind: "convert" })}
                        >
                          Convert to application
                        </Button>
                      ) : (
                        <p className="m-0 text-xs text-[var(--issm-muted)]">
                          {leadIsTerminal
                            ? "This lead is closed, so it can no longer be converted."
                            : "You do not have permission to convert this lead."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </section>

          {canManageLeadOps ? (
            <div className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow-soft)]">
              <button
                type="button"
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
                aria-expanded={templateWhatsAppOpen}
                onClick={() => setTemplateWhatsAppOpen((open) => !open)}
              >
                <span>
                  <span className="block text-sm font-bold text-[var(--issm-ink)]">
                    WhatsApp message
                  </span>
                  <span className="block text-xs text-[var(--issm-muted)]">
                    Queue an approved template. Never sends from the browser.
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-[var(--issm-brand)]">
                  {templateWhatsAppOpen ? "Hide" : "Open"}
                </span>
              </button>
              {templateWhatsAppOpen ? (
                <div className="border-t border-[var(--issm-line)] p-4">
                  <WhatsAppManualComposer
                    leadId={lead.id}
                    leadName={admissionLeadDisplayName(lead) || lead.lead_number}
                    mobile={lead.mobile}
                    templates={whatsappTemplates}
                    consentStatus={whatsappConsentStatus}
                    recentJobs={communicationJobs}
                    canManage={canManageLeadOps}
                    embedded
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {canManageLeadOps || canViewCommunicationHistory ? (
            <CommunicationsHistorySection jobs={communicationJobs} canRetry={canManageLeadOps} />
          ) : null}
        </div>

        {/* ------------------------ Lead Intelligence ---------------------- */}
        <aside
          className="order-1 space-y-4 lg:order-2 lg:col-span-4"
          aria-label="Lead Intelligence"
        >
          <h2 className="m-0 px-1 text-xs font-bold uppercase tracking-wide text-[var(--issm-muted)]">
            Lead Intelligence
          </h2>

          <AdmissionsSectionCard title="Contact">
            <dl className="m-0 min-w-0 max-w-full divide-y divide-[var(--issm-line)]">
              <InfoRow
                label="Mobile"
                value={
                  callHref ? (
                    <a href={callHref} className="text-[var(--issm-navy)]">
                      {lead.mobile}
                    </a>
                  ) : (
                    lead.mobile
                  )
                }
              />
              <InfoRow label="Alternate" value={lead.alternate_mobile ?? "—"} />
              <InfoRow
                label="Email"
                value={
                  lead.email ? (
                    <a href={`mailto:${lead.email}`} className="text-[var(--issm-navy)]">
                      {lead.email}
                    </a>
                  ) : (
                    "—"
                  )
                }
              />
            </dl>
          </AdmissionsSectionCard>

          {canManageLeadOps && whatsappInboxSummary ? (
            <AdmissionsSectionCard title="Cloud API conversation">
              {whatsappInboxSummary.conversationId ? (
                <>
                  <dl className="m-0 divide-y divide-[var(--issm-line)]">
                    <InfoRow
                      label="Status"
                      value={whatsappInboxSummary.status ?? "Open"}
                    />
                    <InfoRow
                      label="Last student message"
                      value={whatsappInboxSummary.lastMessagePreview ?? "—"}
                    />
                    <InfoRow
                      label="Last student reply"
                      value={
                        whatsappInboxSummary.lastInboundAt
                          ? formatDateTime(whatsappInboxSummary.lastInboundAt, timeZone)
                          : "—"
                      }
                    />
                    <InfoRow
                      label="Assigned counsellor"
                      value={whatsappInboxSummary.assignedCounsellorName ?? "Unassigned"}
                    />
                    <InfoRow
                      label="Consent"
                      value={
                        whatsappInboxSummary.consentStatus ??
                        whatsappConsentStatus ??
                        "UNKNOWN"
                      }
                    />
                    <InfoRow
                      label="CS window"
                      value={
                        whatsappInboxSummary.windowOpen
                          ? `Open until ${formatDateTime(
                              whatsappInboxSummary.serviceWindowExpiresAt,
                              timeZone,
                            )}`
                          : "Closed — templates only"
                      }
                    />
                  </dl>
                  <div className="mt-3">
                    <Button asChild size="sm" className="min-h-10">
                      <Link
                        href={`/admissions/whatsapp?c=${whatsappInboxSummary.conversationId}`}
                      >
                        Open Cloud API conversation
                      </Link>
                    </Button>
                  </div>
                </>
              ) : (
                <div className="space-y-2">
                  <p className="m-0 text-sm text-[var(--issm-muted)]">No conversation yet.</p>
                  <p className="m-0 text-xs text-[var(--issm-muted)]">
                    Consent:{" "}
                    {whatsappInboxSummary.consentStatus ??
                      whatsappConsentStatus ??
                      "UNKNOWN"}{" "}
                    · Templates only until a student replies.
                  </p>
                  <Button asChild size="sm" variant="outline" className="min-h-10">
                    <Link href="/admissions/whatsapp">Cloud API inbox</Link>
                  </Button>
                </div>
              )}
            </AdmissionsSectionCard>
          ) : null}

          <AdmissionsSectionCard title="Lead details">
            <dl className="m-0 min-w-0 max-w-full divide-y divide-[var(--issm-line)]">
              <InfoRow label="Programme" value={programmeLabel} />
              <InfoRow label="Offering" value={lead.offering_label ?? "—"} />
              <InfoRow label="College name" value={lead.college_name?.trim() || "—"} />
              <InfoRow label="College degree" value={lead.college_degree?.trim() || "—"} />
              <InfoRow
                label="Received"
                value={formatDateTime(lead.intake_received_at ?? lead.created_at, timeZone)}
              />
              <InfoRow label="Created" value={formatDateTime(lead.created_at, timeZone)} />
              <InfoRow label="Updated" value={formatDateTime(lead.updated_at, timeZone)} />
              <InfoRow label="Added / uploaded by" value={lead.added_by_label ?? "Not recorded"} />
              <InfoRow label="Creation method" value={lead.creation_method_label ?? "Not recorded"} />
              <InfoRow
                label="Import batch"
                value={lead.import_batch_id ? lead.import_batch_id.slice(0, 8) : "—"}
              />
              <InfoRow label="Provider" value={lead.external_provider ?? "Not recorded"} />
              <InfoRow
                label="Form / Campaign"
                value={lead.external_form_or_campaign ?? "Not recorded"}
              />
            </dl>
            {lead.enquiry_summary ? (
              <p className="m-0 mt-2 rounded-md bg-[var(--issm-bg)] px-3 py-2 text-sm text-[var(--issm-ink)]">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Enquiry / notes
                </span>
                {lead.enquiry_summary}
              </p>
            ) : null}
            {intakeReceipts.length > 0 ? (
              <p className="m-0 mt-2 text-xs">
                <Link
                  href="/admissions/integrations/history"
                  className="underline underline-offset-2"
                >
                  Open Intake Monitor
                </Link>
              </p>
            ) : null}
          </AdmissionsSectionCard>
        </aside>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Mobile sticky action bar                                           */}
      {/* ------------------------------------------------------------------ */}
      <nav
        aria-label="Quick actions"
        className="issm-adm-lead-sticky-actions flex items-stretch gap-1 border-t border-[var(--issm-line)] bg-[var(--issm-surface)] p-2 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] lg:hidden"
      >
        {canLogCall ? (
          <button
            type="button"
            className={cn(sheetBtn, "cursor-pointer text-[var(--issm-navy)]")}
            onClick={() => setModal({ kind: "call" })}
            title="Dial and record call outcome"
          >
            <Phone className="h-5 w-5" aria-hidden />
            Call
          </button>
        ) : callHref ? (
          <a
            href={callHref}
            className={cn(sheetBtn, "text-[var(--issm-navy)]")}
            onClick={() => logChannel("PHONE")}
            title="Opens phone dialer only — not a completed call"
          >
            <Phone className="h-5 w-5" aria-hidden />
            Call
          </a>
        ) : (
          <span aria-disabled className={cn(sheetBtn, "text-[var(--issm-muted)] opacity-50")}>
            <Phone className="h-5 w-5" aria-hidden />
            Call
          </span>
        )}
        <button
          type="button"
          className={cn(sheetBtn, "cursor-pointer text-[var(--issm-green)]")}
          onClick={() => setWhatsAppComposerOpen(true)}
          title="Compose a personal WhatsApp message"
          disabled={!waHref}
        >
          <MessageCircle className="h-5 w-5" aria-hidden />
          WhatsApp
        </button>
        {canSendStudentRecordEmail && hasEmail ? (
          <button
            type="button"
            className={cn(sheetBtn, "cursor-pointer text-[var(--issm-navy)]")}
            onClick={() => {
              setEmailComposerKey((value) => value + 1);
              setEmailComposerOpen(true);
            }}
          >
            <Mail className="h-5 w-5" aria-hidden />
            Email
          </button>
        ) : hasEmail ? (
          <a
            href={`mailto:${lead.email}`}
            className={cn(sheetBtn, "text-[var(--issm-navy)]")}
            onClick={() => logChannel("EMAIL")}
            title="Opens email client — not marked sent by CRM"
          >
            <Mail className="h-5 w-5" aria-hidden />
            Open Email
          </a>
        ) : null}
        {canAddFollowup ? (
          <button
            type="button"
            className={cn(sheetBtn, "cursor-pointer bg-[var(--issm-brand)] text-white")}
            onClick={() => setModal({ kind: "followup" })}
          >
            <CalendarPlus className="h-5 w-5" aria-hidden />
            Follow-up
          </button>
        ) : null}
      </nav>

      <StudentEmailComposer
        key={emailComposerKey}
        open={emailComposerOpen}
        onClose={() => setEmailComposerOpen(false)}
        stage="LEAD"
        studentName={admissionLeadDisplayName(lead) || lead.lead_number}
        stageLabel={lead.status}
        recipientEmail={lead.email}
        contextLabel={`${lead.lead_number}${lead.programme_name ? ` · ${lead.programme_name}` : ""}`}
        leadId={lead.id}
        applicationId={lead.converted_application_id}
        canSchedule={canScheduleStudentRecordEmail}
        canWriteCustom={canWriteCustomEmailContent}
        institutionSenderLabel={institutionSenderLabel}
      />

      <LeadCommunicationComposerShell
        open={whatsAppComposerOpen}
        onClose={() => setWhatsAppComposerOpen(false)}
        studentName={admissionLeadDisplayName(lead) || lead.lead_number}
        mobile={lead.mobile}
        onOpenWhatsApp={() => logChannel("WHATSAPP")}
      />
      <ManualEmailComposer
        open={customEmailOpen}
        onClose={() => setCustomEmailOpen(false)}
        moduleCode="ADMISSIONS"
        recordLabel={admissionLeadDisplayName(lead) || lead.lead_number}
        suggestedTo={lead.email}
        leadId={lead.id}
        applicationId={lead.converted_application_id}
        canWriteCustom={canWriteCustomEmailContent}
      />

      {/* ------------------------------------------------------------------ */}
      {/* Modals                                                             */}
      {/* ------------------------------------------------------------------ */}
      {modal?.kind === "followup" ? (
        <FollowupModal
          institutionId={institutionId}
          leadId={lead.id}
          onSuccess={(outcome) => applyCrmDelta(outcome.delta)}
          onClose={closeModal}
        />
      ) : null}
      {modal?.kind === "note" ? (
        <NoteModal
          institutionId={institutionId}
          leadId={lead.id}
          onSuccess={(outcome) => applyCrmDelta(outcome.delta)}
          onClose={closeModal}
        />
      ) : null}
      {modal?.kind === "call" ? (
        <CallModal
          institutionId={institutionId}
          leadId={lead.id}
          mobile={lead.mobile}
          leadLabel={admissionLeadDisplayName(lead) || lead.lead_number}
          counselorName={roleLabel}
          onSuccess={(outcome) => applyCrmDelta(outcome.delta)}
          onClose={closeModal}
          onDialOpened={() => logChannel("PHONE")}
        />
      ) : null}
      {modal?.kind === "task" ? (
        <TaskModal
          institutionId={institutionId}
          leadId={lead.id}
          staffOptions={staffOptions}
          canManageLeadOps={canManageLeadOps}
          onSuccess={(outcome) => applyCrmDelta(outcome.delta)}
          onClose={closeModal}
        />
      ) : null}
      {modal?.kind === "status" ? (
        <StatusModal
          institutionId={institutionId}
          leadId={lead.id}
          current={lead.status}
          allowed={allowedStatuses}
          onSuccess={(outcome) => applyCrmDelta(outcome.delta)}
          onClose={closeModal}
        />
      ) : null}
      {modal?.kind === "convert" ? (
        <ConvertModal
          lead={lead}
          institutionId={institutionId}
          openOfferings={openOfferings}
          offeringUniversities={offeringUniversities}
          matchingApplicants={matchingApplicants}
          onClose={closeModal}
        />
      ) : null}
      {modal?.kind === "followup-action" ? (
        <FollowupActionModal
          intent={modal.intent}
          item={modal.item}
          institutionId={institutionId}
          leadId={lead.id}
          onSuccess={(outcome) => applyCrmDelta(outcome.delta)}
          onClose={closeModal}
        />
      ) : null}
      {modal?.kind === "primary-source" ? (
        <PrimarySourceModal
          leadId={lead.id}
          institutionId={institutionId}
          sources={activeSources}
          currentSourceId={
            sourceAttributions.find((row) => row.is_primary)?.source_id ??
            lead.primary_source_id ??
            ""
          }
          onClose={closeModal}
        />
      ) : null}
      {canAssign ? (
        <LeadAssignDialog
          open={modal?.kind === "assign"}
          onClose={closeModal}
          institutionId={institutionId}
          staffOptions={staffOptions.map((staff) => ({ ...staff, role_code: staff.role_code ?? "" }))}
          target={{
            mode: "single",
            leadId: lead.id,
            leadLabel: `${admissionLeadDisplayName(lead)} · ${lead.lead_number}`,
            currentOwnerId: lead.assigned_to_user_id ?? null,
            currentOwnerName: lead.assigned_to_name ?? null,
          }}
        />
      ) : null}
      <LeadDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        institutionId={institutionId}
        mode="single"
        leadId={lead.id}
        leadLabel={`${admissionLeadDisplayName(lead)} · ${lead.lead_number}`}
        onSuccess={(message) => {
          report({ ok: true, message });
          router.push("/admissions/leads");
        }}
      />
    </div>
  );
}
