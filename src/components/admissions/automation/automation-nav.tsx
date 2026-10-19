"use client";

import Link from "next/link";
import { AdmissionsSectionCard } from "@/components/admissions/ui";

const TABS = [
  { href: "/admissions/automation", label: "Overview", key: "overview" },
  { href: "/admissions/automation/rules", label: "Rules", key: "rules" },
  { href: "/admissions/automation/templates", label: "Templates", key: "templates" },
  { href: "/admissions/automation/channels", label: "Channels", key: "channels" },
  { href: "/admissions/automation/operations", label: "Operations", key: "operations" },
  { href: "/admissions/automation/diagnostics", label: "Diagnostics", key: "diagnostics" },
] as const;

export function AutomationNav({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <nav
      className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-2"
      aria-label="Automation sections"
    >
      {TABS.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "rounded-md bg-[var(--issm-brand-soft)] px-3 py-1.5 text-sm font-semibold text-[var(--issm-brand-dark)]"
                : "rounded-md px-3 py-1.5 text-sm text-[var(--issm-muted)] hover:bg-[var(--issm-surface-muted)] hover:text-[var(--issm-ink)]"
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AutomationOverviewCards() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <AdmissionsSectionCard title="Rules" description="Map domain events to WhatsApp or Email templates.">
        <Link href="/admissions/automation/rules" className="text-sm font-medium text-[var(--issm-primary)]">
          Manage rules →
        </Link>
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="Templates" description="Email and WhatsApp template bodies with allowlisted variables.">
        <Link href="/admissions/automation/templates" className="text-sm font-medium text-[var(--issm-primary)]">
          Manage templates →
        </Link>
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="Channels" description="Enable WhatsApp Cloud API or Email. Secrets are write-only.">
        <Link href="/admissions/automation/channels" className="text-sm font-medium text-[var(--issm-primary)]">
          Configure channels →
        </Link>
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="Operations" description="Inspect outbound job history, filter failures, and retry.">
        <Link href="/admissions/automation/operations" className="text-sm font-medium text-[var(--issm-primary)]">
          View operations →
        </Link>
      </AdmissionsSectionCard>
      <AdmissionsSectionCard
        title="Email diagnostics"
        description="Send one allowlisted internal SMTP acceptance test. Never contacts applicants."
      >
        <Link href="/admissions/automation/diagnostics" className="text-sm font-medium text-[var(--issm-primary)]">
          Open diagnostics →
        </Link>
      </AdmissionsSectionCard>
    </div>
  );
}
