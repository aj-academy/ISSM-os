"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsApplicationProgress,
  AdmissionsDrawer,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  toneForLeadStatus,
  type TimelineItem,
} from "@/components/admissions/ui";
import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";
import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_SOURCE_LABELS,
  admissionLeadDisplayName,
  type AdmissionCommunicationJob,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
} from "@/types/admissions";

function formatDateTime(value: string | null | undefined) {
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
    return { label: "Open follow-ups", href: `/admissions/leads/${lead.id}#lead-followups` };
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
}: {
  data: LeadWorkspaceDeskData | null;
  onClosePath: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("overview");

  if (!data) return null;
  const { lead } = data;
  const next = nextActionForLead(lead);

  function close() {
    router.push(onClosePath);
  }

  const journeyItems: (TimelineItem & { time: string })[] = [
    ...data.crmEvents.map((event) => ({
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

  return (
    <AdmissionsDrawer
      open
      onClose={close}
      title={admissionLeadDisplayName(lead)}
      description={`${lead.lead_number} · ${ADMISSION_LEAD_SOURCE_LABELS[lead.source]}`}
      wide
    >
      <div className="mb-3 flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={
              tab === item.id
                ? "rounded border border-[var(--issm-navy)] bg-[var(--issm-navy)] px-2.5 py-1 text-[11px] font-semibold text-white"
                : "rounded border border-[var(--issm-line)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--issm-navy)]"
            }
            aria-pressed={tab === item.id}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <AdmissionsStatusBadge
              domain="lead"
              value={lead.status}
              tone={toneForLeadStatus(lead.status)}
            />
            <span className="text-xs text-[var(--issm-muted)]">{lead.mobile}</span>
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="font-semibold uppercase text-[var(--issm-muted)]">Programme</dt>
              <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                {lead.programme_code
                  ? `${lead.programme_code} — ${lead.programme_name}`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-[var(--issm-muted)]">Counsellor</dt>
              <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                {lead.assigned_to_name ?? "Unassigned"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-[var(--issm-muted)]">Primary source</dt>
              <dd className="m-0 mt-0.5 text-[var(--issm-ink)]">
                {ADMISSION_LEAD_SOURCE_LABELS[lead.source]}
                <span className="mt-0.5 block text-[10px] text-[var(--issm-muted)]">
                  Primary source is attribution-locked by policy
                </span>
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
          <div className="rounded-lg border border-[var(--issm-brand)]/30 bg-[var(--issm-brand)]/5 px-3 py-2">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Next action
            </p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href={next.href}>{next.label}</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={`/admissions/leads/${lead.id}`}>Full lead page</Link>
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "journey" ? (
        <AdmissionsTimeline
          items={journeyItems.slice(0, 40)}
          empty="No journey events recorded yet."
        />
      ) : null}

      {tab === "communication" ? (
        <div className="space-y-4 text-sm">
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase text-[var(--issm-muted)]">
              Logged calls
            </h3>
            {data.calls.length === 0 ? (
              <p className="text-xs text-[var(--issm-muted)]">No calls logged.</p>
            ) : (
              <ul className="m-0 space-y-2 p-0">
                {data.calls.slice(0, 12).map((call) => (
                  <li
                    key={call.id}
                    className="list-none rounded border border-[var(--issm-line)] px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {ADMISSION_LEAD_CALL_OUTCOME_LABELS[call.outcome]}
                      </span>
                      <span className="text-[11px] text-[var(--issm-muted)]">
                        {formatDateTime(call.called_at)}
                      </span>
                    </div>
                    <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                      {call.staff_name ?? "Staff"}
                      {call.duration_seconds != null ? ` · ${call.duration_seconds}s` : ""}
                    </p>
                    {call.remarks ? <p className="m-0 mt-1 text-xs">{call.remarks}</p> : null}
                    <p className="m-0 mt-1 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                      Logged activity
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <Button asChild size="sm" variant="outline" className="mt-2">
              <Link href={`/admissions/leads/${lead.id}#lead-calls`}>Log call</Link>
            </Button>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase text-[var(--issm-muted)]">
              Follow-ups
            </h3>
            {data.followups.length === 0 ? (
              <p className="text-xs text-[var(--issm-muted)]">No follow-ups.</p>
            ) : (
              <ul className="m-0 space-y-1.5 p-0 text-xs">
                {data.followups.slice(0, 8).map((item) => (
                  <li key={item.id} className="list-none">
                    <span className="font-semibold">{item.status}</span>
                    {" · "}
                    {item.summary}
                    {item.due_at ? ` · due ${formatDateTime(item.due_at)}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase text-[var(--issm-muted)]">
              Communication jobs
            </h3>
            {data.communicationJobs.length === 0 ? (
              <p className="text-xs text-[var(--issm-muted)]">
                No queued/sent jobs. External providers remain deferred.
              </p>
            ) : (
              <ul className="m-0 space-y-1.5 p-0 text-xs">
                {data.communicationJobs.slice(0, 8).map((job) => (
                  <li key={job.id} className="list-none">
                    {job.channel} · {job.status}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {tab === "application" ? (
        <div className="space-y-3 text-sm">
          {lead.status !== "CONVERTED" || !lead.converted_application_id ? (
            <>
              <p className="m-0 font-semibold text-[var(--issm-ink)]">Application not started</p>
              <p className="m-0 text-xs text-[var(--issm-muted)]">
                Lead → Applicant → Application remain separate entities. Convert when the lead is
                qualified.
              </p>
              {lead.status === "QUALIFIED" ||
              lead.status === "FOLLOW_UP" ||
              lead.status === "CONTACTED" ? (
                <Button asChild size="sm">
                  <Link href={`/admissions/leads/${lead.id}#lead-convert`}>Start conversion</Link>
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <p className="m-0 text-xs text-[var(--issm-muted)]">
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
                <p className="text-xs text-[var(--issm-muted)]">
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
