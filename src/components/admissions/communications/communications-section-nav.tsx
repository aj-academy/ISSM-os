"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { communicationsHref } from "@/lib/admissions/communications/center-routes";

export function CommunicationsSectionNav({
  baseHref,
  current,
  tabs,
  extraParams,
  ariaLabel,
}: {
  baseHref: string;
  current: string;
  tabs: ReadonlyArray<{ id: string; label: string }>;
  extraParams?: Record<string, string | undefined>;
  ariaLabel: string;
}) {
  return (
    <nav
      className="-mx-1 flex gap-1 overflow-x-auto border-b border-[var(--issm-line)] px-1 pb-2"
      aria-label={ariaLabel}
    >
      {tabs.map((tab) => {
        const params = new URLSearchParams();
        params.set("tab", tab.id);
        if (extraParams) {
          for (const [key, value] of Object.entries(extraParams)) {
            if (value) params.set(key, value);
          }
        }
        const href = communicationsHref(baseHref, params);
        const active = tab.id === current;
        return (
          <Link
            key={tab.id}
            href={href}
            prefetch={false}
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
