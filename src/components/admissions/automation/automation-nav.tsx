"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { AutomationStatusGlossary } from "@/components/admissions/automation/automation-shell";
import type { AutomationOverviewStatus } from "@/server/services/admissions/communications/automation-overview";

const TABS = [
  { href: "/admissions/communications/email-automation", label: "Overview", key: "overview" },
  { href: "/admissions/communications/email-automation?tab=rules", label: "Rules", key: "rules" },
  { href: "/admissions/communications/whatsapp-automation?tab=journeys", label: "WhatsApp journeys", key: "whatsapp-journeys" },
  { href: "/admissions/communications/email-campaigns?tab=templates", label: "Templates", key: "templates" },
  { href: "/admissions/communications/email-campaigns?tab=settings", label: "Channels", key: "channels" },
  { href: "/admissions/communications/email-automation?tab=history", label: "Operations", key: "operations" },
  { href: "/admissions/communications/whatsapp-automation?tab=ops", label: "WhatsApp operations", key: "whatsapp-ops" },
  { href: "/admissions/communications/email-campaigns?tab=settings", label: "Diagnostics", key: "diagnostics" },
] as const;

export function AutomationNav({ current }: { current: (typeof TABS)[number]["key"] | "whatsapp-connect" }) {
  return (
    <nav
      className="-mx-1 flex gap-1 overflow-x-auto border-b border-[var(--issm-line)] px-1 pb-2"
      aria-label="Automation sections"
    >
      {TABS.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-md px-3 py-1.5 text-[12px] font-semibold transition",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]",
              active
                ? "bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]"
                : "text-[var(--issm-muted)] hover:bg-[var(--issm-surface-muted)] hover:text-[var(--issm-ink)]",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

function humanizeJobLabel(value: string) {
  return value
    .replace(/[._-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function toneForJob(status: string) {
  if (status === "SENT" || status === "DELIVERED") return "success" as const;
  if (status === "FAILED") return "danger" as const;
  if (status === "PENDING" || status === "PROCESSING") return "info" as const;
  return "neutral" as const;
}

export function AutomationOverviewCards({ overview }: { overview?: AutomationOverviewStatus | null }) {
  if (!overview) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          { href: "/admissions/communications/email-automation?tab=rules", title: "Rules", body: "Map domain events to templates." },
          {
            href: "/admissions/communications/whatsapp-automation?tab=journeys",
            title: "WhatsApp journeys",
            body: "Configurable admissions journeys · default disabled.",
          },
          { href: "/admissions/communications/email-campaigns?tab=templates", title: "Templates", body: "Email and WhatsApp bodies." },
          { href: "/admissions/communications/email-campaigns?tab=settings", title: "Channels", body: "Provider config · secrets write-only." },
          { href: "/admissions/communications/email-automation?tab=history", title: "Operations", body: "Job history and authorized retries." },
          {
            href: "/admissions/communications/email-campaigns?tab=settings",
            title: "Email diagnostics",
            body: "Internal SMTP acceptance tests.",
          },
        ].map((item) => (
          <AdmissionsSectionCard key={item.href} title={item.title} description={item.body}>
            <Link href={item.href} className="text-sm font-medium text-[var(--issm-primary)]">
              Open →
            </Link>
          </AdmissionsSectionCard>
        ))}
      </div>
    );
  }

  const providerLabel =
    overview.emailProviderKind === "smtp"
      ? "SMTP"
      : overview.emailProviderKind === "resend"
        ? "Resend"
        : String(overview.emailProviderKind);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <AdmissionsStatCard
          label="Rules enabled"
          value={`${overview.rulesEnabled}/${overview.rulesTotal}`}
          href="/admissions/communications/email-automation?tab=rules"
          hint="Institution automation rules"
          tone="brand"
        />
        <AdmissionsStatCard
          label="Queue pending"
          value={overview.pendingJobs}
          href="/admissions/communications/email-automation?tab=history&status=PENDING"
          hint="Jobs waiting for the worker"
          tone={overview.pendingJobs > 0 ? "warning" : "default"}
        />
        <AdmissionsStatCard
          label="Sent (7 days)"
          value={overview.sentJobsRecent}
          href="/admissions/communications/email-automation?tab=history&status=SENT"
          hint="Email service accepted — not mailbox proof"
          tone="success"
        />
        <AdmissionsStatCard
          label="Failed (7 days)"
          value={overview.failedJobsRecent}
          href="/admissions/communications/email-automation?tab=history&status=FAILED"
          hint="Review in Operations"
          tone={overview.failedJobsRecent > 0 ? "danger" : "default"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <AdmissionsSectionCard
          className="lg:col-span-2"
          title="Operational snapshot"
          description="Configuration and queue — not delivery guarantees."
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Email provider
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold">{providerLabel}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Outbound
              </dt>
              <dd className="m-0 mt-1">
                <AdmissionsStatusBadge
                  label={overview.outboundConfigured ? "Configured" : "Incomplete"}
                  tone={overview.outboundConfigured ? "success" : "warning"}
                />
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Active templates
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold">{overview.templatesActive}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Channels enabled
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold">{overview.channelsEnabled}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Reminders pending
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold">
                {overview.remindersDue === null ? "—" : overview.remindersDue}
              </dd>
            </div>
          </dl>
          <div className="mt-3 border-t border-[var(--issm-line)] pt-3">
            <AutomationStatusGlossary />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/admissions/communications/email-campaigns?tab=settings"
              className="rounded-md bg-[var(--issm-brand-soft)] px-3 py-1.5 text-[12px] font-semibold text-[var(--issm-brand-dark)]"
            >
              Email diagnostics
            </Link>
            <Link
              href="/admissions/communications/email-campaigns?tab=settings"
              className="rounded-md border border-[var(--issm-line)] px-3 py-1.5 text-[12px] font-semibold text-[var(--issm-ink)]"
            >
              Channels
            </Link>
          </div>
        </AdmissionsSectionCard>

        <AdmissionsSectionCard
          className="lg:col-span-3"
          title="Recent communications"
          description="Newest institution messages. Open Operations for filters and retries."
          actions={
            <Link
              href="/admissions/communications/email-automation?tab=history"
              className="text-[12px] font-semibold text-[var(--issm-primary)]"
            >
              View all →
            </Link>
          }
        >
          {overview.recentJobs.length === 0 ? (
            <p className="m-0 text-sm text-[var(--issm-muted)]">No recent messages.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                    <th className="py-2 pr-3 font-semibold">When</th>
                    <th className="py-2 pr-3 font-semibold">Channel</th>
                    <th className="py-2 pr-3 font-semibold">Trigger</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentJobs.map((job) => (
                    <tr key={job.id} className="border-b border-[var(--issm-line)]/70">
                      <td className="py-2 pr-3 text-[12px]">
                        {formatDisplayDateTime(job.created_at)}
                      </td>
                      <td className="py-2 pr-3 text-[12px]">{humanizeJobLabel(job.channel)}</td>
                      <td className="py-2 pr-3 text-[12px]">{humanizeJobLabel(job.trigger_source)}</td>
                      <td className="py-2">
                        <AdmissionsStatusBadge
                          label={humanizeJobLabel(job.status)}
                          tone={toneForJob(job.status)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdmissionsSectionCard>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            { href: "/admissions/communications/email-automation?tab=rules", title: "Rules", body: "Enable triggers safely." },
            {
              href: "/admissions/communications/whatsapp-automation?tab=journeys",
              title: "WhatsApp journeys",
              body: "Disabled by default. Consent and live sending are required.",
            },
            { href: "/admissions/communications/email-campaigns?tab=templates", title: "Templates", body: "Preview subjects and bodies." },
            { href: "/admissions/communications/email-campaigns?tab=settings", title: "Channels", body: "Configure without exposing secrets." },
            {
              href: "/admissions/communications/email-automation?tab=history",
              title: "Operations",
              body: "Inspect messages and authorized retries.",
            },
          ] as const
        ).map((item) => (
          <AdmissionsSectionCard key={item.href} title={item.title} description={item.body} inset>
            <Link href={item.href} className="text-[12px] font-semibold text-[var(--issm-primary)]">
              Open →
            </Link>
          </AdmissionsSectionCard>
        ))}
      </div>
    </div>
  );
}
