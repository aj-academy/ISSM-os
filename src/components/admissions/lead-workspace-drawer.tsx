"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsApplicationProgress,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsLoadingState,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  toneForLeadStatus,
  type TimelineItem,
} from "@/components/admissions/ui";
import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";
import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { buildLeadActivityEntries } from "@/lib/admissions/lead-activity-timeline";
import { extractLatestReassignmentHint } from "@/lib/admissions/lead-journey-hint";
import { leadListSourceName } from "@/lib/admissions/lead-list-presentation";
import { admissionsTelHref } from "@/lib/admissions/phone-links";
import { cn } from "@/lib/utils";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  admissionLeadDisplayName,
  type AdmissionCommunicationJob,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
} from "@/types/admissions";

/** Compact label/value row for desk Overview — stacked on mobile, inline on sm+. */
function DeskOverviewRow({
  label,
  value,
  className,
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-0.5 border-b border-[var(--issm-line)]/70 py-2.5 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4",
        className,
      )}
    >
      <dt className="m-0 shrink-0 text-[11px] font-medium text-[var(--issm-muted)] sm:w-[7.5rem]">
        {label}
      </dt>
      <dd
        className="m-0 min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[var(--issm-ink)] sm:text-right"
        style={{ overflowWrap: "anywhere", wordBreak: "break-word" }}
      >
        {value}
      </dd>
    </div>
  );
}

function DeskOverviewSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <h3 className="m-0 mb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--issm-muted)]">
        {title}
      </h3>
      <dl className="m-0">{children}</dl>
    </section>
  );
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
  onClose,
  loading = false,
  timeZone = null,
  initialTab = "overview",
}: {
  data: LeadWorkspaceDeskData | null;
  onClosePath?: string;
  /** Preferred close path — avoids full RSC remount when provided. */
  onClose?: () => void;
  loading?: boolean;
  timeZone?: string | null;
  /** Open Journey (or another tab) when the drawer is opened from Lead Desk. */
  initialTab?: TabId;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>(initialTab);
  const formatDateTime = (value: string | null | undefined) =>
    formatAdmissionDateTime(value, timeZone);

  function close() {
    if (onClose) {
      onClose();
      return;
    }
    if (onClosePath) router.push(onClosePath);
  }

  if (loading && !data) {
    return (
      <AdmissionsDrawer open onClose={close} title="Lead desk" description="Loading…">
        <AdmissionsLoadingState label="Opening lead workspace…" className="min-h-[12rem] py-8" />
      </AdmissionsDrawer>
    );
  }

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

  const assignmentEvents = data.assignmentEvents ?? [];
  const previousCounsellorHint = extractLatestReassignmentHint(assignmentEvents);

  const journeyItems: TimelineItem[] = buildLeadActivityEntries({
    assignmentEvents,
    followups: data.followups,
    calls: data.calls,
    crmEvents: data.crmEvents,
    communicationJobs: data.communicationJobs,
    timeZone,
    leadCreatedAt: lead.created_at,
  }).map(({ time: _time, kind: _kind, ...rest }) => rest);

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
        {lead.next_follow_up_at ? (
          <span className="rounded-full bg-[var(--issm-brand-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--issm-brand-dark)]">
            Next follow-up · {formatDateTime(lead.next_follow_up_at)}
          </span>
        ) : (
          <span className="text-[11px] text-[var(--issm-muted)]">No follow-up scheduled</span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Lead workspace sections"
        className="mb-4 flex gap-0 overflow-x-auto border-b border-[var(--issm-line)]"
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
                  ? "-mb-px shrink-0 cursor-pointer border-b-2 border-[var(--issm-brand)] px-3 py-2.5 text-[12px] font-semibold text-[var(--issm-brand-dark)]"
                  : "-mb-px shrink-0 cursor-pointer border-b-2 border-transparent px-3 py-2.5 text-[12px] font-semibold text-[var(--issm-muted)] transition-colors hover:text-[var(--issm-ink)]"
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
          className="space-y-5"
        >
          <section className="min-w-0" aria-labelledby="desk-overview-contact">
            <h3
              id="desk-overview-contact"
              className="m-0 mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--issm-muted)]"
            >
              Contact
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {admissionsTelHref(lead.mobile) ? (
                <a
                  href={admissionsTelHref(lead.mobile)!}
                  className="issm-adm-focus-ring flex min-w-0 cursor-pointer items-center gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2.5 no-underline transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]"
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[var(--issm-brand)] shadow-[var(--issm-shadow-soft)]">
                    <Phone className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                      Mobile
                    </span>
                    <span className="block truncate text-[13px] font-semibold text-[var(--issm-ink)]">
                      {lead.mobile}
                    </span>
                  </span>
                </a>
              ) : (
                <div className="flex min-w-0 items-center gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[var(--issm-muted)] shadow-[var(--issm-shadow-soft)]">
                    <Phone className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                      Mobile
                    </span>
                    <span className="block text-[13px] font-semibold text-[var(--issm-muted)]">—</span>
                  </span>
                </div>
              )}
              {lead.email ? (
                <a
                  href={`mailto:${lead.email}`}
                  className="issm-adm-focus-ring flex min-w-0 cursor-pointer items-center gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2.5 no-underline transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]"
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[var(--issm-brand)] shadow-[var(--issm-shadow-soft)]">
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                      Email
                    </span>
                    <span
                      className="block text-[13px] font-semibold text-[var(--issm-ink)]"
                      style={{ overflowWrap: "anywhere", wordBreak: "break-word" }}
                    >
                      {lead.email}
                    </span>
                  </span>
                </a>
              ) : (
                <div className="flex min-w-0 items-center gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[var(--issm-muted)] shadow-[var(--issm-shadow-soft)]">
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                      Email
                    </span>
                    <span className="block text-[13px] font-semibold text-[var(--issm-muted)]">—</span>
                  </span>
                </div>
              )}
            </div>
          </section>

          <DeskOverviewSection title="Interest & ownership">
            <DeskOverviewRow label="Programme" value={programmeLabel} />
            <DeskOverviewRow
              label="Counsellor"
              value={
                lead.assigned_to_name ?? (
                  <span className="text-[var(--issm-amber)]">Unassigned</span>
                )
              }
            />
            <DeskOverviewRow
              label="Source"
              value={leadListSourceName(lead)}
            />
            <DeskOverviewRow label="Added by" value={lead.added_by_label ?? "—"} />
            <DeskOverviewRow
              label="Next follow-up"
              value={formatDateTime(lead.next_follow_up_at)}
            />
          </DeskOverviewSection>

          <section
            aria-label="Activity"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--issm-line)] pt-3 text-[11px] text-[var(--issm-muted)]"
          >
            <span>
              <span className="font-medium">Created</span>{" "}
              <span className="tabular-nums text-[var(--issm-ink)]">
                {formatDateTime(lead.created_at)}
              </span>
            </span>
            <span aria-hidden className="hidden text-[var(--issm-line)] sm:inline">
              ·
            </span>
            <span>
              <span className="font-medium">Updated</span>{" "}
              <span className="tabular-nums text-[var(--issm-ink)]">
                {formatDateTime(lead.updated_at)}
              </span>
            </span>
          </section>
        </div>
      ) : null}

      {tab === "journey" ? (
        <div role="tabpanel" id="lead-panel-journey" aria-labelledby="lead-tab-journey" className="space-y-3">
          {loading && journeyItems.length === 0 ? (
            <AdmissionsLoadingState label="Loading journey…" className="min-h-[8rem] py-6" />
          ) : (
            <>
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
              {assignmentEvents.length > 0 ? (
                <section
                  className="rounded-lg border border-[var(--issm-line)] bg-white px-3 py-3"
                  aria-label="Assignment history"
                  data-testid="drawer-assignment-history"
                >
                  <h3 className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
                    Assignment History
                  </h3>
                  <ol className="m-0 mt-2 list-none space-y-2 p-0">
                    {assignmentEvents.map((event) => {
                      const action =
                        event.event_type === "LEAD_REASSIGNED"
                          ? "Reassigned"
                          : event.event_type === "LEAD_ASSIGNED"
                            ? "Assigned"
                            : "Assignment recorded";
                      const previousOwner =
                        event.previous_owner_name ??
                        (event.previous_owner_user_id ? "Another counsellor" : "Unassigned");
                      const newOwner =
                        event.new_owner_name ??
                        (event.new_owner_user_id ? "Another counsellor" : "Unassigned");
                      const note = event.reason ?? event.admin_remarks;
                      return (
                        <li
                          key={event.id}
                          className="border-t border-[var(--issm-line)] pt-2 text-xs"
                        >
                          <p className="m-0 font-medium text-[var(--issm-ink)]">
                            {action} · {formatDateTime(event.performed_at)}
                          </p>
                          <p className="m-0 mt-0.5 text-[var(--issm-muted)]">
                            {previousOwner} → {newOwner}
                            {event.performed_by_name ? " · By " + event.performed_by_name : ""}
                          </p>
                          {note ? (
                            <p className="m-0 mt-0.5 text-[var(--issm-muted)]">Reason: {note}</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ) : null}
              {journeyItems.length === 0 ? (
                <AdmissionsEmptyState
                  title="No journey events yet"
                  description="Calls, follow-ups, and CRM actions will appear here as they are logged."
                  className="py-6"
                />
              ) : (
                <AdmissionsTimeline items={journeyItems.slice(0, 40)} />
              )}
            </>
          )}
        </div>
      ) : null}

      {tab === "communication" ? (
        <div
          role="tabpanel"
          id="lead-panel-communication"
          aria-labelledby="lead-tab-communication"
          className="space-y-5 text-sm"
        >
          {loading &&
          data.calls.length === 0 &&
          data.followups.length === 0 &&
          data.communicationJobs.length === 0 ? (
            <AdmissionsLoadingState label="Loading communication…" className="min-h-[8rem] py-6" />
          ) : (
            <>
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
            </>
          )}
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
