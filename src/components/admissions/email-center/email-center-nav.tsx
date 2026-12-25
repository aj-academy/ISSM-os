"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { emailCenterFiltersToParams, type EmailCenterFilters } from "@/lib/admissions/email-center/filters";

const TABS = [
  { id: "overview" as const, label: "Overview" },
  { id: "history" as const, label: "Email History" },
  { id: "reports" as const, label: "Reports" },
];

export function EmailCenterNav({
  filters,
}: {
  filters: EmailCenterFilters;
}) {
  return (
    <nav
      className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-px"
      aria-label="Email Center sections"
    >
      {TABS.map((tab) => {
        const next = emailCenterFiltersToParams({
          ...filters,
          tab: tab.id,
          jobId: tab.id === "history" ? filters.jobId : null,
          page: tab.id === "history" ? filters.page : 1,
        });
        const href = next.toString()
          ? `/admissions/communications/email-campaigns?${next.toString()}`
          : "/admissions/communications/email-campaigns";
        const active = filters.tab === tab.id;
        return (
          <Link
            key={tab.id}
            href={href}
            prefetch={false}
            className={cn(
              "rounded-t-md px-3 py-2 text-sm font-medium no-underline transition",
              active
                ? "border border-b-0 border-[var(--issm-line)] bg-[var(--issm-surface)] text-[var(--issm-ink)]"
                : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
            )}
            aria-current={active ? "page" : undefined}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
