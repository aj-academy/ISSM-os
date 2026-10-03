"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  admissionsControlClassName,
  toneForLeadStatus,
  type TimelineItem,
} from "@/components/admissions/ui";
import {
  addLeadFollowupAction,
  assignLeadAction,
  changeLeadStatusAction,
  convertLeadAction,
  type AdmissionsLeadsActionResult,
} from "@/server/actions/admissions-leads";
import {
  reassignLeadAction,
  type AdmissionsLeadAssignmentActionResult,
} from "@/server/actions/admissions-lead-assignment";
import {
  cancelCrmTaskAction,
  cancelFollowupAction,
  completeCrmTaskAction,
  completeFollowupAction,
  createCrmTaskAction,
  createScheduledFollowupAction,
  logCallAction,
  rescheduleFollowupAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-crm";
import { CommunicationsHistorySection } from "@/components/admissions/automation/communications-history";
import { SourceIntelligenceCard } from "@/components/admissions/source-intelligence-card";
import { buildSourceIntelligenceView } from "@/lib/admissions/source-intelligence";
import type {
  AdmissionLeadSourceAttributionView,
  AdmissionLeadSourceOption,
} from "@/lib/admissions/lead-source-catalogue";
import type {
  AdmissionLeadCrmEvent,
  AdmissionLeadIntakeReceiptSummary,
} from "@/server/services/admissions/crm-events";
import { changeLeadPrimarySourceAction } from "@/server/actions/admissions-lead-sources";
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
  type AdmissionCrmTask,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
  type AdmissionLeadStatus,
} from "@/types/admissions";
import type { AdmissionsLeadSourcesActionResult } from "@/server/actions/admissions-lead-sources";

type StaffOption = { id: string; full_name: string; email: string };
type OfferingOption = { id: string; label: string };

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const INTAKE_TIMELINE_TITLES: Partial<Record<AdmissionLeadCrmEvent["event_type"], string>> = {
  LEAD_RECEIVED: "Lead received",
  LEAD_IMPORTED: "Lead imported",
  LEAD_CREATED_FROM_INTEGRATION: "Lead created from integration",
  INTEGRATION_DUPLICATE: "Repeat enquiry from integration (duplicate)",
};

function isFollowupOpenDue(followup: AdmissionLeadFollowupRecord) {
  return followup.status === "OPEN" && Boolean(followup.due_at);
}

function isFollowupHistoryLog(followup: AdmissionLeadFollowupRecord) {
  return followup.status !== "OPEN" || !followup.due_at;
}

export function AdmissionsLeadDetail({
  lead,
  followups,
  calls,
  tasks,
  matchingApplicants,
  staffOptions,
  openOfferings,
  institutionId,
  canManageLeads,
  canManageApplications,
  canManageLeadOps = false,
  canManageLeadSources = false,
  assignmentEvents = [],
  crmEvents = [],
  intakeReceipts = [],
  sourceAttributions = [],
  activeSources = [],
  communicationJobs = [],
  roleLabel,
}: {
  lead: AdmissionLeadListItem;
  followups: AdmissionLeadFollowupRecord[];
  calls: AdmissionLeadCall[];
  tasks: AdmissionCrmTask[];
  matchingApplicants: AdmissionApplicant[];
  staffOptions: StaffOption[];
  openOfferings: OfferingOption[];
  institutionId: string;
  canManageLeads: boolean;
  canManageApplications: boolean;
  canManageLeadOps?: boolean;
  canManageLeadSources?: boolean;
  assignmentEvents?: AdmissionLeadAssignmentEvent[];
  crmEvents?: AdmissionLeadCrmEvent[];
  intakeReceipts?: AdmissionLeadIntakeReceiptSummary[];
  sourceAttributions?: AdmissionLeadSourceAttributionView[];
  activeSources?: AdmissionLeadSourceOption[];
  communicationJobs?: AdmissionCommunicationJob[];
  roleLabel: string;
}) {
  const router = useRouter();
  const [convertMode, setConvertMode] = useState<"EXISTING" | "NEW">(
    matchingApplicants.length > 0 ? "EXISTING" : "NEW",
  );
  const allowed = ADMISSION_LEAD_TRANSITIONS[lead.status];
  const leadIsTerminal = ["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status);

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await changeLeadStatusAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [assignResult, assignAction, assignPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await assignLeadAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [followupResult, followupAction, followupPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await addLeadFollowupAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [convertResult, convertAction, convertPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await convertLeadAction(formData);
      if (result.ok) {
        if (result.convertedApplicationId) {
          router.push(`/admissions/applications/${result.convertedApplicationId}`);
        } else {
          router.refresh();
        }
      }
      return result;
    },
    null,
  );

  const [reassignResult, reassignAction, reassignPending] = useActionState(
    async (_prev: AdmissionsLeadAssignmentActionResult | null, formData: FormData) => {
      const result = await reassignLeadAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [scheduleResult, scheduleAction, schedulePending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await createScheduledFollowupAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [callResult, callAction, callPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await logCallAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [taskResult, taskAction, taskPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await createCrmTaskAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [, followupQuickAction, followupQuickPending] = useActionState(
    async (
      _prev: AdmissionsCrmActionResult | null,
      formData: FormData,
    ): Promise<AdmissionsCrmActionResult> => {
      const intent = String(formData.get("intent") ?? "");
      let result: AdmissionsCrmActionResult;
      if (intent === "complete") result = await completeFollowupAction(formData);
      else if (intent === "reschedule") result = await rescheduleFollowupAction(formData);
      else result = await cancelFollowupAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [, taskQuickAction, taskQuickPending] = useActionState(
    async (
      _prev: AdmissionsCrmActionResult | null,
      formData: FormData,
    ): Promise<AdmissionsCrmActionResult> => {
      const intent = String(formData.get("intent") ?? "");
      const result =
        intent === "complete"
          ? await completeCrmTaskAction(formData)
          : await cancelCrmTaskAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const openFollowups = followups.filter(isFollowupOpenDue);
  const historyFollowups = followups.filter(isFollowupHistoryLog);
  const openTasks = tasks.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS");
  const closedTasks = tasks.filter((t) => t.status === "COMPLETED" || t.status === "CANCELLED");
  const canConvertLead =
    canManageLeads &&
    canManageApplications &&
    ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"].includes(lead.status);
  const showCrmQuickActions = canManageLeads && !leadIsTerminal;

  const timelineItems: TimelineItem[] = [
    ...assignmentEvents.map((event) => ({
      id: `assign-${event.id}`,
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
      meta: `${formatDateTime(event.performed_at)}${
        event.performed_by_name ? ` · ${event.performed_by_name}` : ""
      }`,
      tone: "neutral" as const,
      time: event.performed_at,
    })),
    ...followups.map((item) => ({
      id: `followup-${item.id}`,
      title:
        item.status === "OPEN"
          ? `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} scheduled · ${item.summary}`
          : `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} ${
              item.status === "CANCELLED" ? "cancelled" : "completed"
            } · ${item.summary}`,
      detail: item.outcome ? `Outcome: ${item.outcome}` : undefined,
      meta: `${formatDateTime(item.due_at ?? item.occurred_at)}${
        item.created_by_name ? ` · ${item.created_by_name}` : ""
      }`,
      tone:
        item.status === "COMPLETED"
          ? ("success" as const)
          : item.status === "CANCELLED"
            ? ("danger" as const)
            : ("neutral" as const),
      time: item.due_at ?? item.occurred_at,
    })),
    ...calls.map((call) => ({
      id: `call-${call.id}`,
      title: `Call · ${ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}`,
      detail: call.remarks ?? undefined,
      meta: `${formatDateTime(call.called_at)}${call.staff_name ? ` · ${call.staff_name}` : ""}`,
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
      title: `Task ${ADMISSION_CRM_TASK_STATUS_LABELS[task.status].toLowerCase()} · ${task.title}`,
      detail: task.assigned_to_name ? `Owner: ${task.assigned_to_name}` : undefined,
      meta: formatDateTime(task.due_at ?? task.created_at),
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
        title: "Follow-up rescheduled",
        detail:
          event.from_value && event.to_value
            ? `${formatDateTime(event.from_value)} → ${formatDateTime(event.to_value)}`
            : undefined,
        meta: `${formatDateTime(event.performed_at)}${
          event.performed_by_name ? ` · ${event.performed_by_name}` : ""
        }`,
        tone: "warning" as const,
        time: event.performed_at,
      })),
    ...crmEvents
      .filter((event) => INTAKE_TIMELINE_TITLES[event.event_type])
      .map((event) => ({
        id: `crm-event-${event.id}`,
        title: INTAKE_TIMELINE_TITLES[event.event_type]!,
        detail: event.remarks ?? undefined,
        meta: formatDateTime(event.performed_at),
        tone: event.event_type === "INTEGRATION_DUPLICATE" ? ("warning" as const) : ("neutral" as const),
        time: event.performed_at,
      })),
    ...sourceAttributions.map((attr) => ({
      id: `source-attr-${attr.id}`,
      title: attr.is_primary
        ? `Lead received · ${attr.source_name ?? admissionLeadSourceLabel(attr.source_code)}`
        : attr.origin === "APPLICATION" || attr.origin === "WEBSITE"
          ? `Application channel · ${attr.source_name ?? admissionLeadSourceLabel(attr.source_code)}`
          : `Existing lead received again · ${attr.source_name ?? admissionLeadSourceLabel(attr.source_code)}`,
      detail: attr.form_or_campaign ?? attr.origin,
      meta: formatDateTime(attr.first_seen_at),
      tone: "neutral" as const,
      time: attr.first_seen_at,
    })),
  ]
    .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    .map(({ time: _time, ...rest }) => rest);

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title={admissionLeadDisplayName(lead)}
        description={`${lead.lead_number} · ${admissionLeadSourceLabel(lead.source)}`}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <AdmissionsStatusBadge
              domain="lead"
              value={lead.status}
              tone={toneForLeadStatus(lead.status)}
            />
            <span>{roleLabel}</span>
            <span>Assigned: {lead.assigned_to_name ?? "Unassigned"}</span>
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {lead.status === "CONVERTED" && lead.converted_application_id ? (
              <Button asChild size="sm">
                <Link href={`/admissions/applications/${lead.converted_application_id}`}>
                  Open application
                </Link>
              </Button>
            ) : null}
            {canConvertLead ? (
              <Button asChild size="sm">
                <Link href="#lead-convert">Convert to application</Link>
              </Button>
            ) : null}
            {showCrmQuickActions ? (
              <Button asChild size="sm" variant={canConvertLead ? "outline" : "default"}>
                <Link href="#lead-followups">Schedule follow-up</Link>
              </Button>
            ) : null}
            {showCrmQuickActions ? (
              <Button asChild variant="outline" size="sm">
                <Link href="#lead-calls">Log call</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href="/admissions/work">My Work</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admissions/leads">Back to leads</Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <AdmissionsSectionCard title="Overview" className="lg:col-span-2">
          <div className="grid gap-3 text-sm md:grid-cols-2">
            <p>
              <span className="font-semibold">Mobile:</span> {lead.mobile}
            </p>
            <p>
              <span className="font-semibold">Email:</span> {lead.email ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Alternate mobile:</span>{" "}
              {lead.alternate_mobile ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Programme interest:</span>{" "}
              {lead.programme_code
                ? `${lead.programme_code} — ${lead.programme_name}`
                : "Undecided"}
            </p>
            <p>
              <span className="font-semibold">Offering:</span> {lead.offering_label ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Next follow-up:</span>{" "}
              {formatDateTime(lead.next_follow_up_at)}
            </p>
            <p className="md:col-span-2">
              <span className="font-semibold">Enquiry / notes:</span>{" "}
              {lead.enquiry_summary ?? "—"}
            </p>
          </div>
        </AdmissionsSectionCard>

        <SourceIntelligenceCard
          intelligence={buildSourceIntelligenceView({
            lead,
            attributions: sourceAttributions,
            intakeReceipts,
            closingSourceLabel:
              sourceAttributions.find((row) => row.source_id === lead.closing_source_id)
                ?.source_name ??
              (lead.closing_source_id
                ? activeSources.find((row) => row.id === lead.closing_source_id)?.name ?? null
                : null),
          })}
          historySources={sourceAttributions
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
            .filter(Boolean) as AdmissionLeadSourceOption[]}
          canManageClosing={canManageLeadSources}
          showLeadLink={false}
        />
        {canManageLeadSources && activeSources.length > 0 ? (
          <AdmissionsSectionCard title="Primary acquisition" description="First-valid source. Changing primary is audited and does not erase history.">
            <PrimarySourceChangeForm
              leadId={lead.id}
              institutionId={institutionId}
              sources={activeSources}
              currentSourceId={
                sourceAttributions.find((row) => row.is_primary)?.source_id ??
                lead.primary_source_id ??
                ""
              }
            />
          </AdmissionsSectionCard>
        ) : null}

        <AdmissionsSectionCard inset title="Intake metadata">
          <dl className="grid gap-2 text-sm md:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Received at
              </dt>
              <dd className="m-0">
                {formatDateTime(lead.intake_received_at ?? lead.created_at)}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                External provider
              </dt>
              <dd className="m-0">{lead.external_provider ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Form / Campaign
              </dt>
              <dd className="m-0">{lead.external_form_or_campaign ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Updated
              </dt>
              <dd className="m-0">{formatDateTime(lead.updated_at)}</dd>
            </div>
          </dl>
          {intakeReceipts.length > 0 ? (
            <p className="m-0 mt-3 text-xs">
              <Link
                href="/admissions/integrations/history"
                className="underline underline-offset-2"
              >
                Open Intake Monitor
              </Link>
            </p>
          ) : null}
        </AdmissionsSectionCard>
      </div>

      <AdmissionsSectionCard
        title="Activity timeline"
        description="Assignment history, follow-up, call, and task activity, merged chronologically."
      >
        <AdmissionsTimeline items={timelineItems} empty="No activity recorded yet." />
      </AdmissionsSectionCard>

      {canManageLeadOps ? <CommunicationsHistorySection jobs={communicationJobs} /> : null}

      {canManageLeadOps && lead.status !== "CONVERTED" ? (
        <Card>
          <CardHeader>
            <CardTitle>Reassign lead</CardTitle>
            <CardDescription>
              Reassigning a lead that already has an owner requires a reason for the audit trail.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={reassignAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="newAssigneeUserId" className="text-xs font-semibold uppercase">
                  New assignee
                </label>
                <select
                  id="newAssigneeUserId"
                  name="newAssigneeUserId"
                  required
                  className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select counsellor
                  </option>
                  {staffOptions.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-[240px] flex-1 space-y-1">
                <label htmlFor="reassignReason" className="text-xs font-semibold uppercase">
                  Reason
                </label>
                <Input id="reassignReason" name="reason" required />
              </div>
              <Button type="submit" disabled={reassignPending}>
                {reassignPending ? "Reassigning…" : "Reassign"}
              </Button>
              {reassignResult && !reassignResult.ok ? (
                <p className="w-full text-sm text-red-700" role="alert">
                  {reassignResult.message}
                </p>
              ) : null}
              {reassignResult && reassignResult.ok ? (
                <p className="w-full text-sm text-[var(--issm-green)]">{reassignResult.message}</p>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : null}

      {lead.status === "CONVERTED" ? (
        <AdmissionsSectionCard
          title="Application link"
          description={`Converted ${formatDateTime(lead.converted_at)}`}
        >
          <div className="flex flex-wrap gap-3">
            {lead.converted_applicant_id ? (
              <Button asChild variant="outline">
                <Link href={`/admissions/applicants/${lead.converted_applicant_id}`}>
                  Open applicant
                </Link>
              </Button>
            ) : null}
            {lead.converted_application_id ? (
              <Button asChild>
                <Link href={`/admissions/applications/${lead.converted_application_id}`}>
                  Open application
                </Link>
              </Button>
            ) : null}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      <Card id="lead-followups">
        <CardHeader>
          <CardTitle>Follow-ups</CardTitle>
          <CardDescription>
            Scheduled follow-ups (with due dates) and the historical interaction log.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
              Scheduled
            </h4>
            {openFollowups.length === 0 ? (
              <p className="text-sm text-[var(--issm-muted)]">No scheduled follow-ups.</p>
            ) : (
              <ul className="space-y-2">
                {openFollowups.map((item) => (
                  <li
                    key={item.id}
                    className="rounded border border-[var(--issm-border)] px-3 py-2 text-sm"
                  >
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
                      Due: {formatDateTime(item.due_at)}
                    </p>
                    {canManageLeads ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <form action={followupQuickAction} className="flex items-end gap-2">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="leadId" value={lead.id} />
                          <input type="hidden" name="intent" value="complete" />
                          <Input name="outcome" placeholder="Outcome" className="h-8 w-40" />
                          <Button type="submit" size="sm" disabled={followupQuickPending}>
                            Complete
                          </Button>
                        </form>
                        <form action={followupQuickAction} className="flex items-end gap-2">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="leadId" value={lead.id} />
                          <input type="hidden" name="institutionId" value={institutionId} />
                          <input type="hidden" name="intent" value="reschedule" />
                          <Input
                            name="dueAt"
                            type="datetime-local"
                            required
                            className="h-8"
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={followupQuickPending}
                          >
                            Reschedule
                          </Button>
                        </form>
                        <form action={followupQuickAction} className="flex items-end gap-2">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="leadId" value={lead.id} />
                          <input type="hidden" name="institutionId" value={institutionId} />
                          <input type="hidden" name="intent" value="cancel" />
                          <Input name="reason" placeholder="Cancel reason" required className="h-8 w-40" />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={followupQuickPending}
                          >
                            Cancel
                          </Button>
                        </form>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {canManageLeads && !leadIsTerminal ? (
            <form
              action={scheduleAction}
              className="grid gap-3 rounded border border-[var(--issm-border)] p-3 md:grid-cols-2"
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="scheduleFollowUpType" className="text-xs font-semibold uppercase">
                  Type
                </label>
                <select
                  id="scheduleFollowUpType"
                  name="followUpType"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue="CALL"
                >
                  {ADMISSION_LEAD_FOLLOWUP_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="scheduleDueAt" className="text-xs font-semibold uppercase">
                  Due
                </label>
                <Input id="scheduleDueAt" name="dueAt" type="datetime-local" required />
              </div>
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="scheduleSummary" className="text-xs font-semibold uppercase">
                  Summary
                </label>
                <Input id="scheduleSummary" name="summary" required />
              </div>
              {scheduleResult && !scheduleResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {scheduleResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={schedulePending}>
                  {schedulePending ? "Scheduling…" : "Schedule follow-up"}
                </Button>
              </div>
            </form>
          ) : null}

          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
              History log
            </h4>
            {historyFollowups.length === 0 ? (
              <p className="text-sm text-[var(--issm-muted)]">No follow-up history yet.</p>
            ) : (
              <ul className="space-y-3">
                {historyFollowups.map((item) => (
                  <li
                    key={item.id}
                    className="rounded border border-[var(--issm-border)] px-3 py-2 text-sm"
                  >
                    <p className="font-semibold">
                      {formatDateTime(item.occurred_at)} ·{" "}
                      {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]}
                    </p>
                    <p>{item.summary}</p>
                    {item.outcome ? (
                      <p className="text-[var(--issm-muted)]">Outcome: {item.outcome}</p>
                    ) : null}
                    {item.next_follow_up_at ? (
                      <p className="text-[var(--issm-muted)]">
                        Next: {formatDateTime(item.next_follow_up_at)}
                      </p>
                    ) : null}
                    {item.created_by_name ? (
                      <p className="text-xs text-[var(--issm-muted)]">By {item.created_by_name}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {canManageLeads && !leadIsTerminal ? (
            <form
              action={followupAction}
              className="grid gap-3 rounded border border-[var(--issm-border)] p-3 md:grid-cols-2"
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="followUpType" className="text-xs font-semibold uppercase">
                  Type
                </label>
                <select
                  id="followUpType"
                  name="followUpType"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue="CALL"
                >
                  {ADMISSION_LEAD_FOLLOWUP_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="occurredAt" className="text-xs font-semibold uppercase">
                  Occurred at
                </label>
                <Input id="occurredAt" name="occurredAt" type="datetime-local" />
              </div>
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="summary" className="text-xs font-semibold uppercase">
                  Summary
                </label>
                <Input id="summary" name="summary" required />
              </div>
              <div className="space-y-1">
                <label htmlFor="outcome" className="text-xs font-semibold uppercase">
                  Outcome
                </label>
                <Input id="outcome" name="outcome" />
              </div>
              <div className="space-y-1">
                <label htmlFor="nextFollowUpAt" className="text-xs font-semibold uppercase">
                  Next follow-up
                </label>
                <Input id="nextFollowUpAt" name="nextFollowUpAt" type="datetime-local" />
              </div>
              {followupResult && !followupResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {followupResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={followupPending}>
                  {followupPending ? "Saving…" : "Add follow-up"}
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card id="lead-calls">
        <CardHeader>
          <CardTitle>Calls</CardTitle>
          <CardDescription>Call outcomes for this lead. No telephony integration.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {calls.length === 0 ? (
            <p className="text-sm text-[var(--issm-muted)]">No calls logged yet.</p>
          ) : (
            <ul className="space-y-2">
              {calls.map((call) => (
                <li
                  key={call.id}
                  className="rounded border border-[var(--issm-border)] px-3 py-2 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="m-0 font-semibold">
                      {formatDateTime(call.called_at)} ·{" "}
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
                    <p className="m-0 text-xs text-[var(--issm-muted)]">By {call.staff_name}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canManageLeads ? (
            <form action={callAction} className="grid gap-3 rounded border border-[var(--issm-border)] p-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="callOutcome" className="text-xs font-semibold uppercase">
                  Outcome
                </label>
                <select
                  id="callOutcome"
                  name="outcome"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue="CONNECTED"
                >
                  {ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => (
                    <option key={outcome} value={outcome}>
                      {ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="callDuration" className="text-xs font-semibold uppercase">
                  Duration (seconds)
                </label>
                <Input id="callDuration" name="durationSeconds" type="number" min={0} />
              </div>
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="callRemarks" className="text-xs font-semibold uppercase">
                  Remarks
                </label>
                <Input id="callRemarks" name="remarks" />
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="createFollowupAfterCall"
                  name="createFollowupAfterCall"
                  type="checkbox"
                  value="true"
                  className="h-4 w-4"
                />
                <label htmlFor="createFollowupAfterCall" className="text-xs font-semibold uppercase">
                  Schedule callback follow-up
                </label>
              </div>
              <div className="space-y-1">
                <label htmlFor="followupDueAt" className="text-xs font-semibold uppercase">
                  Callback due
                </label>
                <Input id="followupDueAt" name="followupDueAt" type="datetime-local" />
              </div>
              {callResult && !callResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {callResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={callPending}>
                  {callPending ? "Logging…" : "Log call"}
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tasks</CardTitle>
          <CardDescription>Lightweight follow-through tasks tied to this lead.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {openTasks.length === 0 && closedTasks.length === 0 ? (
            <p className="text-sm text-[var(--issm-muted)]">No tasks yet.</p>
          ) : (
            <ul className="space-y-2">
              {[...openTasks, ...closedTasks].map((task) => (
                <li
                  key={task.id}
                  className="rounded border border-[var(--issm-border)] px-3 py-2 text-sm"
                >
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
                    Owner: {task.assigned_to_name ?? "—"} · Due: {formatDateTime(task.due_at)}
                  </p>
                  {(task.status === "OPEN" || task.status === "IN_PROGRESS") &&
                  canManageLeads ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <form action={taskQuickAction}>
                        <input type="hidden" name="id" value={task.id} />
                        <input type="hidden" name="leadId" value={lead.id} />
                        <input type="hidden" name="intent" value="complete" />
                        <Button type="submit" size="sm" disabled={taskQuickPending}>
                          Complete
                        </Button>
                      </form>
                      <form action={taskQuickAction}>
                        <input type="hidden" name="id" value={task.id} />
                        <input type="hidden" name="leadId" value={lead.id} />
                        <input type="hidden" name="institutionId" value={institutionId} />
                        <input type="hidden" name="intent" value="cancel" />
                        <Button type="submit" size="sm" variant="outline" disabled={taskQuickPending}>
                          Cancel
                        </Button>
                      </form>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canManageLeads ? (
            <form action={taskAction} className="grid gap-3 rounded border border-[var(--issm-border)] p-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="taskTitle" className="text-xs font-semibold uppercase">
                  Title
                </label>
                <Input id="taskTitle" name="title" required />
              </div>
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="taskDescription" className="text-xs font-semibold uppercase">
                  Description
                </label>
                <Input id="taskDescription" name="description" />
              </div>
              <div className="space-y-1">
                <label htmlFor="taskAssignee" className="text-xs font-semibold uppercase">
                  Assign to
                </label>
                <select
                  id="taskAssignee"
                  name="assignedToUserId"
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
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
              </div>
              <div className="space-y-1">
                <label htmlFor="taskDueAt" className="text-xs font-semibold uppercase">
                  Due
                </label>
                <Input id="taskDueAt" name="dueAt" type="datetime-local" />
              </div>
              {taskResult && !taskResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {taskResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={taskPending}>
                  {taskPending ? "Creating…" : "Create task"}
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      {canManageLeads && lead.status !== "CONVERTED" ? (
        <Card>
          <CardHeader>
            <CardTitle>CRM actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {allowed.length > 0 ? (
              <form action={statusAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={lead.id} />
                <div className="space-y-1">
                  <label htmlFor="status" className="text-xs font-semibold uppercase">
                    Change status
                  </label>
                  <select
                    id="status"
                    name="status"
                    required
                    className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select status
                    </option>
                    {allowed.map((status) => (
                      <option key={status} value={status}>
                        {ADMISSION_LEAD_STATUS_LABELS[status as AdmissionLeadStatus]}
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" disabled={statusPending}>
                  Update status
                </Button>
                {statusResult && !statusResult.ok ? (
                  <p className="w-full text-sm text-red-700" role="alert">
                    {statusResult.message}
                  </p>
                ) : null}
              </form>
            ) : null}

            {canManageLeadOps ? (
              <form action={assignAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={lead.id} />
                <div className="space-y-1">
                  <label htmlFor="assignedToUserId" className="text-xs font-semibold uppercase">
                    Assign staff
                  </label>
                  <select
                    id="assignedToUserId"
                    name="assignedToUserId"
                    className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue={lead.assigned_to_user_id ?? ""}
                  >
                    <option value="">Unassigned</option>
                    {staffOptions.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" variant="outline" disabled={assignPending}>
                  Save assignment
                </Button>
                {assignResult && !assignResult.ok ? (
                  <p className="w-full text-sm text-red-700" role="alert">
                    {assignResult.message}
                  </p>
                ) : null}
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {canConvertLead ? (
        <Card id="lead-convert">
          <CardHeader>
            <CardTitle>Convert to application</CardTitle>
            <CardDescription>
              Search-first applicant reuse, then create a Phase 3A draft application against an OPEN
              offering.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={convertMode === "EXISTING" ? "default" : "outline"}
                onClick={() => setConvertMode("EXISTING")}
              >
                Use existing applicant
              </Button>
              <Button
                type="button"
                size="sm"
                variant={convertMode === "NEW" ? "default" : "outline"}
                onClick={() => setConvertMode("NEW")}
              >
                Create new applicant
              </Button>
            </div>

            <form action={convertAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <input type="hidden" name="mode" value={convertMode} />

              <div className="space-y-1 md:col-span-2">
                <label
                  htmlFor="admissionProgramOfferingId"
                  className="text-xs font-semibold uppercase"
                >
                  Programme offering
                </label>
                <select
                  id="admissionProgramOfferingId"
                  name="admissionProgramOfferingId"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue={lead.admission_program_offering_id ?? ""}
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
              </div>

              {convertMode === "EXISTING" ? (
                <div className="space-y-1 md:col-span-2">
                  <label htmlFor="applicantId" className="text-xs font-semibold uppercase">
                    Existing applicant
                  </label>
                  <select
                    id="applicantId"
                    name="applicantId"
                    required
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue={matchingApplicants[0]?.id ?? ""}
                  >
                    <option value="" disabled>
                      Select applicant
                    </option>
                    {matchingApplicants.map((applicant) => (
                      <option key={applicant.id} value={applicant.id}>
                        {admissionLeadDisplayName(applicant)} · {applicant.mobile} ·{" "}
                        {applicant.email}
                      </option>
                    ))}
                  </select>
                  {matchingApplicants.length === 0 ? (
                    <p className="text-sm text-[var(--issm-muted)]">
                      No matching ACTIVE applicants found for this mobile/email. Create a new
                      applicant instead.
                    </p>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <label htmlFor="firstName" className="text-xs font-semibold uppercase">
                      First name
                    </label>
                    <Input id="firstName" name="firstName" defaultValue={lead.first_name} required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="middleName" className="text-xs font-semibold uppercase">
                      Middle name
                    </label>
                    <Input
                      id="middleName"
                      name="middleName"
                      defaultValue={lead.middle_name ?? ""}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="lastName" className="text-xs font-semibold uppercase">
                      Last name
                    </label>
                    <Input id="lastName" name="lastName" defaultValue={lead.last_name} required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="mobile" className="text-xs font-semibold uppercase">
                      Mobile
                    </label>
                    <Input id="mobile" name="mobile" defaultValue={lead.mobile} required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="email" className="text-xs font-semibold uppercase">
                      Email
                    </label>
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      defaultValue={lead.email ?? ""}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="alternateMobile" className="text-xs font-semibold uppercase">
                      Alternate mobile
                    </label>
                    <Input
                      id="alternateMobile"
                      name="alternateMobile"
                      defaultValue={lead.alternate_mobile ?? ""}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="dateOfBirth" className="text-xs font-semibold uppercase">
                      Date of birth
                    </label>
                    <Input id="dateOfBirth" name="dateOfBirth" type="date" />
                  </div>
                </>
              )}

              {convertResult && !convertResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {convertResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button
                  type="submit"
                  disabled={
                    convertPending ||
                    openOfferings.length === 0 ||
                    (convertMode === "EXISTING" && matchingApplicants.length === 0)
                  }
                >
                  {convertPending ? "Converting…" : "Convert lead"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function PrimarySourceChangeForm({
  leadId,
  institutionId,
  sources,
  currentSourceId,
}: {
  leadId: string;
  institutionId: string;
  sources: AdmissionLeadSourceOption[];
  currentSourceId: string;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsLeadSourcesActionResult | null, formData: FormData) => {
      const next = await changeLeadPrimarySourceAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );

  return (
    <form action={action} className="space-y-2 rounded-md border border-[var(--issm-line)] p-3">
      <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        Change primary source
      </p>
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="leadId" value={leadId} />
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
        <Input id="reason" name="reason" required minLength={3} placeholder="Why is primary attribution changing?" />
      </AdmissionsField>
      {result && !result.ok ? <AdmissionsErrorState description={result.message} /> : null}
      {result?.ok ? (
        <p className="m-0 text-xs text-[var(--issm-green)]" role="status">
          {result.message}
        </p>
      ) : null}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Update primary source"}
      </Button>
    </form>
  );
}
