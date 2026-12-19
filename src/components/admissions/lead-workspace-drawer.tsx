"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsApplicationProgress,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  toneForLeadStatus,
  type TimelineItem,
} from "@/components/admissions/ui";
import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";
import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { LeadAssignmentChain } from "@/components/admissions/lead-assignment-chain";
import { extractLatestReassignmentHint } from "@/lib/admissions/lead-journey-hint";
import { admissionsTelHref } from "@/lib/admissions/phone-links";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  admissionLeadSourceLabel,
  admissionLeadDisplayName,
  type AdmissionCommunicationJob,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
} from "@/types/admissions";

function nextActionForLead(lead: AdmissionLeadListItem): { label: string; href: string } {
  if (lead.status === "CONVERTED" && lead.converted_application_id) {
    return {
      label: "Open application",
      href: `/admissions/applications/${lead.converted_application_id}`,
    };
  }
  if (lead.status === "NEW" || lead.status === "CONTACTED") {
    return { label: "Log call", href: `/admissions/leads/${lead.id}#lead-calls` };
  }
  if (lead.status === "FOLLOW_UP" || lead.next_follow_up_at) {
    return { label: "Add follow-up", href: `/admissions/leads/${lead.id}#lead-followups` };
  }
  if (lead.status === "QUALIFIED") {
    return { label: "Convert to application", href: `/admissions/leads/${lead.id}#lead-convert` };
  }
  return { label: "Open full lead", href: `/admissions/leads/${lead.id}` };
}

export type LeadWorkspaceDeskData = {
  lead: AdmissionLeadListItem;
  followups: AdmissionLeadFollowupRecord[];
  calls: AdmissionLeadCall[];
  crmEvents: AdmissionLeadCrmEvent[];
  assignmentEvents?: AdmissionLeadAssignmentEvent[];
  communicationJobs: AdmissionCommunicationJob[];
  applicationStages: LifecycleStage[] | null;
  applicationNumber: string | null;
  applicationStatus: string | null;
};

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "journey", label: "Journey" },
  { id: "communication", label: "Communication" },
  { id: "application", label: "Application" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function AdmissionsLeadWorkspaceDrawer({
  data,
  onClosePath,
  timeZone = null,
}: {
  data: LeadWorkspaceDeskData | null;
  onClosePath: string;
  timeZone?: string | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("overview");
  const formatDateTime = (value: string | null | undefined) =>
    formatAdmissionDateTime(value, timeZone);

  if (!data) return null;
  const { lead } = data;
  const next = nextActionForLead(lead);
  const callHref = `/admissions/leads/${lead.id}#lead-calls`;
  const followUpHref = `/admissions/leads/${lead.id}#lead-followups`;
  const fullLeadHref = `/admissions/leads/${lead.id}`;
  const secondaryHref =
    lead.status === "CONVERTED"
      ? null
      : next.href === callHref
        ? { label: "Add follow-up", href: followUpHref }
        : next.href === followUpHref
          ? { label: "Log call", href: callHref }
          : { label: "Log call", href: callHref };

  function close() {
    router.push(onClosePath);
  }

  const assignmentEvents = data.assignmentEvents ?? [];
  const previousCounsellorHint = extractLatestReassignmentHint(assignmentEvents);
  const filteredCrmEvents =
    assignmentEvents.length > 0
      ? data.crmEvents.filter(
          (event) => event.event_type !== "LEAD_ASSIGNED" && event.event_type !== "LEAD_REASSIGNED",
        )
      : data.crmEvents;

  const journeyItems: (TimelineItem & { time: string })[] = [
    ...assignmentEvents.map((event) => ({
      id: `assign-${event.id}`,
      title: `${event.event_type.replaceAll("_", " ")}${
        event.new_owner_name ? ` → ${event.new_owner_name}` : ""
      }`,
      detail:
        [
          event.previous_owner_name
            ? `From: ${event.previous_owner_name}`
            : event.previous_owner_user_id
              ? "From: another counsellor"
              : null,
          event.reason,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      meta: `${formatDateTime(event.performed_at)}${
        event.performed_by_name ? ` · ${event.performed_by_name}` : ""
      }`,
      time: event.performed_at,
    })),
    ...filteredCrmEvents.map((event) => ({
      id: `crm-${event.id}`,
      title: event.event_type.replaceAll("_", " "),
      detail: event.remarks ?? event.to_value ?? undefined,
      meta: `${formatDateTime(event.performed_at)}${
        event.performed_by_name ? ` · ${event.performed_by_name}` : ""
      }`,
      time: event.performed_at,
    })),
    ...data.calls.map((call) => ({
      id: `call-${call.id}`,
      title: `Call · ${ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}`,
      detail: call.remarks ?? undefined,
      meta: `${formatDateTime(call.called_at)}${call.staff_name ? ` · ${call.staff_name}` : ""}`,
      time: call.called_at,
    })),
    ...data.followups.map((item) => ({
      id: `fu-${item.id}`,
      title: `Follow-up · ${item.follow_up_type}`,
      detail: item.summary,
      meta: formatDateTime(item.occurred_at || item.due_at || item.created_at),
      time: item.occurred_at || item.due_at || item.created_at,
    })),
  ].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

  const programmeLabel = lead.programme_code
    ? `${lead.programme_code}${lead.programme_name ? ` — ${lead.programme_name}` : ""}`
    : "Programme undecided";

  return (
    <AdmissionsDrawer
      open
      onClose={close}
      wide
      title={admissionLeadDisplayName(lead)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-[11px]">{lead.lead_number}</span>
          <span aria-hidden>·</span>
          <span>{programmeLabel}</span>
          <span aria-hidden>·</span>
          <span>{lead.assigned_to_name ?? "Unassigned"}</span>
        </span>
      }
      footer={
        <>
          <Button asChild size="sm" variant="ghost">
            <Link href={fullLeadHref}>Full details</Link>
          </Button>
          {secondaryHref ? (
            <Button asChild size="sm" variant="outline">
              <Link href={secondaryHref.href}>{secondaryHref.label}</Link>
            </Button>
          ) : null}
          <Button asChild size="sm">
            <Link href={next.href}>{next.label}</Link>
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <AdmissionsStatusBadge
          domain="lead"
          value={lead.status}
          tone={toneForLeadStatus(lead.status)}
        />
        {admissionsTelHref(lead.mobile) ? (
          <a
            href={admissionsTelHref(lead.mobile)!}
            className="text-[12px] font-medium text-[var(--issm-navy)] no-underline hover:underline"
          >
            {lead.mobile}
          </a>
        ) : (
          <span className="text-[12px] text-[var(--issm-muted)]">{lead.mobile}</span>
        )}
        {lead.next_follow_up_at ? (
          <span className="text-[11px] text-[var(--issm-muted)]">
            Next FU · {formatDateTime(lead.next_follow_up_at)}
          </span>
        ) : null}
      </div>

      <div
        role="tablist"
        aria-label="Lead workspace sections"
        className="mb-3 flex gap-1 overflow-x-auto border-b border-[var(--issm-line)] pb-px"
      >
        {TABS.map((item) => {
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`lead-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`lead-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(item.id)}
              className={
                selected
                  ? "shrink-0 rounded-t border border-[var(--issm-line)] border-b-white bg-white px-3 py-2 text-[12px] font-semibold text-[var(--issm-brand-dark)]"
                  : "shrink-0 rounded-t border border-transparent px-3 py-2 text-[12px] font-semibold text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
              }
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" ? (
        <div
          role="tabpanel"
          id="lead-panel-overview"
          aria-labelledby="lead-tab-overview"
          className="space-y-4 text-sm"
        >
          <section className="space-y-2">
            <h3 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Contact
            </h3>
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Mobile</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">{lead.mobile}</dd>
              </div>
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Email</dt>
                <dd className="m-0 mt-0.5 break-all text-[var(--issm-ink)]">
                  {lead.email ?? "—"}
                </dd>
              </div>
            </dl>
          </section>

          <section className="space-y-2">
            <h3 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Interest &amp; ownership
            </h3>
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Programme</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">{programmeLabel}</dd>
              </div>
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Counsellor</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                  {lead.assigned_to_name ?? (
                    <span className="text-[var(--issm-amber)]">Unassigned</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Source</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                  {admissionLeadSourceLabel(lead.source)}
                  {lead.external_provider ? (
                    <span className="mt-0.5 block text-[10px] text-[var(--issm-muted)]">
                      Provider: {lead.external_provider}
                      {lead.external_form_or_campaign
                        ? ` · ${lead.external_form_or_campaign}`
                        : ""}
                    </span>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Next follow-up</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                  {formatDateTime(lead.next_follow_up_at)}
                </dd>
              </div>
            </dl>
          </section>

          <section className="space-y-2">
            <h3 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Activity
            </h3>
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Created</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                  {formatDateTime(lead.created_at)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase text-[var(--issm-muted)]">Updated</dt>
                <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                  {formatDateTime(lead.updated_at)}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : null}

      {tab === "journey" ? (
        <div role="tabpanel" id="lead-panel-journey" aria-labelledby="lead-tab-journey" className="space-y-3">
          {previousCounsellorHint ? (
            <div
              className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs"
              data-testid="drawer-journey-previous-counsellor-hint"
            >
              <p className="m-0 font-semibold text-[var(--issm-ink)]">
                Previously handled by {previousCounsellorHint.previousCounsellorName}
              </p>
              <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Reassigned {formatDateTime(previousCounsellorHint.performedAt)}
                {previousCounsellorHint.reason ? ` · ${previousCounsellorHint.reason}` : ""}
              </p>
            </div>
          ) : null}
          <section className="space-y-2" aria-label="Assignment and reassignment history">
            <h3 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Assignment &amp; Reassignment History
            </h3>
            <LeadAssignmentChain
              events={assignmentEvents}
              currentOwnerId={lead.assigned_to_user_id}
              currentOwnerName={lead.assigned_to_name}
              timeZone={timeZone}
              compact
            />
          </section>
          <section className="space-y-2" aria-label="Lead activity timeline">
            <h3 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Activity Timeline
            </h3>
            {journeyItems.length === 0 ? (
              <AdmissionsEmptyState
                title="No journey events yet"
                description="Calls, follow-ups, and CRM actions will appear here as they are logged."
                className="py-6"
              />
            ) : (
              <AdmissionsTimeline items={journeyItems.slice(0, 40)} />
            )}
          </section>
        </div>
      ) : null}

      {tab === "communication" ? (
        <div
          role="tabpanel"
          id="lead-panel-communication"
          aria-labelledby="lead-tab-communication"
          className="space-y-5 text-sm"
        >
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Calls
            </h3>
            {data.calls.length === 0 ? (
              <AdmissionsEmptyState
                title="No calls logged"
                description="Log the first call from the action bar below."
                className="py-5"
              />
            ) : (
              <ul className="m-0 space-y-0 border-l border-[var(--issm-line)] pl-3">
                {data.calls.slice(0, 12).map((call) => (
                  <li key={call.id} className="list-none pb-3 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--issm-ink)]">
                        {ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-[var(--issm-muted)]">
                        {formatDateTime(call.called_at)}
                      </span>
                    </div>
                    <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
                      {call.staff_name ?? "Staff"}
                      {call.duration_seconds != null ? ` · ${call.duration_seconds}s` : ""}
                    </p>
                    {call.remarks ? (
                      <p className="m-0 mt-1 text-[12px] text-[var(--issm-ink)]">{call.remarks}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Follow-ups
            </h3>
            {data.followups.length === 0 ? (
              <AdmissionsEmptyState
                title="No follow-ups"
                description="Schedule the next touch from the action bar."
                className="py-5"
              />
            ) : (
              <ul className="m-0 space-y-0 border-l border-[var(--issm-line)] pl-3">
                {data.followups.slice(0, 8).map((item) => (
                  <li key={item.id} className="list-none pb-3 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--issm-ink)]">
                        {item.status} · {item.follow_up_type}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-[var(--issm-muted)]">
                        {item.due_at ? `Due ${formatDateTime(item.due_at)}` : formatDateTime(item.created_at)}
                      </span>
                    </div>
                    {item.summary ? (
                      <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">{item.summary}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              Outbound jobs
            </h3>
            {data.communicationJobs.length === 0 ? (
              <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                No queued or sent jobs. WhatsApp / email providers remain deferred.
              </p>
            ) : (
              <ul className="m-0 space-y-1.5 p-0 text-[12px]">
                {data.communicationJobs.slice(0, 8).map((job) => (
                  <li key={job.id} className="list-none text-[var(--issm-ink)]">
                    {job.channel} · {job.status}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {tab === "application" ? (
        <div
          role="tabpanel"
          id="lead-panel-application"
          aria-labelledby="lead-tab-application"
          className="space-y-3 text-sm"
        >
          {lead.status !== "CONVERTED" || !lead.converted_application_id ? (
            <AdmissionsEmptyState
              title="Application not started"
              description="Lead → Applicant → Application remain separate. Convert when the lead is qualified."
              className="py-6"
              action={
                lead.status === "QUALIFIED" ||
                lead.status === "FOLLOW_UP" ||
                lead.status === "CONTACTED" ? (
                  <Button asChild size="sm">
                    <Link href={`/admissions/leads/${lead.id}#lead-convert`}>Start conversion</Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                Lead → Applicant → Application (linked)
              </p>
              <p className="m-0 font-semibold">
                {data.applicationNumber ?? "Application"}{" "}
                {data.applicationStatus ? (
                  <AdmissionsStatusBadge
                    domain="application"
                    value={data.applicationStatus}
                    className="ml-2 align-middle"
                  />
                ) : null}
              </p>
              {data.applicationStages ? (
                <AdmissionsApplicationProgress
                  stages={data.applicationStages}
                  compact
                  title="Admission journey"
                />
              ) : (
                <p className="text-[12px] text-[var(--issm-muted)]">
                  Progress details load on the full application page.
                </p>
              )}
              <Button asChild size="sm">
                <Link href={`/admissions/applications/${lead.converted_application_id}`}>
                  Open full application
                </Link>
              </Button>
            </>
          )}
        </div>
      ) : null}
    </AdmissionsDrawer>
  );
}
