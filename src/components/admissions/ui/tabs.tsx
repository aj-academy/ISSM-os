"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export type AdmissionsTabItem = {
  id: string;
  label: string;
  content: ReactNode;
  badge?: string | number;
};

export function AdmissionsTabs({
  tabs,
  defaultTabId,
  className,
  /** Sync active tab to ?tab= in the URL for shareable deep links. */
  syncToUrl = false,
  paramName = "tab",
}: {
  tabs: AdmissionsTabItem[];
  defaultTabId?: string;
  className?: string;
  syncToUrl?: boolean;
  paramName?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = syncToUrl ? searchParams?.get(paramName) : null;

  const resolveInitial = useCallback(() => {
    if (urlTab && tabs.some((t) => t.id === urlTab)) return urlTab;
    if (defaultTabId && tabs.some((t) => t.id === defaultTabId)) return defaultTabId;
    return tabs[0]?.id;
  }, [urlTab, tabs, defaultTabId]);

  const [active, setActive] = useState(resolveInitial);

  useEffect(() => {
    const next = resolveInitial();
    if (next && next !== active) setActive(next);
    // Only re-sync when the URL tab or available tabs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTab, tabs.map((t) => t.id).join("|"), defaultTabId]);

  function selectTab(id: string) {
    setActive(id);
    if (!syncToUrl) return;
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (id === tabs[0]?.id) params.delete(paramName);
    else params.set(paramName, id);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const current = tabs.find((t) => t.id === active) ?? tabs[0];

  return (
    <div className={cn("space-y-3", className)}>
      <div
        role="tablist"
        aria-label="Application sections"
        className="flex gap-1 overflow-x-auto border-b border-[var(--issm-line)] pb-px"
      >
        {tabs.map((tab) => {
          const selected = tab.id === current?.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className={cn(
                "shrink-0 rounded-t border border-transparent px-3 py-2 text-[12px] font-semibold transition",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]",
                selected
                  ? "border-[var(--issm-line)] border-b-white bg-white text-[var(--issm-brand-dark)]"
                  : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
              onClick={() => selectTab(tab.id)}
            >
              {tab.label}
              {tab.badge !== undefined ? (
                <span className="ml-1.5 rounded bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--issm-muted)]">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {current ? (
        <div
          role="tabpanel"
          id={`panel-${current.id}`}
          aria-labelledby={`tab-${current.id}`}
          className="min-w-0"
        >
          {current.content}
        </div>
      ) : null}
    </div>
  );
}
