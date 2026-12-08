"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export type AdmissionsTabItem = {
  id: string;
  label: string;
  content: ReactNode;
  badge?: string | number;
};

function resolveTabId(
  tabs: AdmissionsTabItem[],
  preferred?: string | null,
  fallback?: string,
) {
  if (preferred && tabs.some((t) => t.id === preferred)) return preferred;
  if (fallback && tabs.some((t) => t.id === fallback)) return fallback;
  return tabs[0]?.id;
}

function writeTabToUrl(pathname: string, paramName: string, tabId: string, firstTabId: string) {
  const params = new URLSearchParams(
    typeof window !== "undefined" ? window.location.search : "",
  );
  if (tabId === firstTabId) params.delete(paramName);
  else params.set(paramName, tabId);
  const qs = params.toString();
  const href = qs ? `${pathname}?${qs}` : pathname;
  window.history.replaceState(window.history.state, "", href);
}

export function AdmissionsTabs({
  tabs,
  defaultTabId,
  className,
  /** Sync active tab to ?tab= in the URL for shareable deep links (no RSC remount). */
  syncToUrl = false,
  paramName = "tab",
  onTabChange,
}: {
  tabs: AdmissionsTabItem[];
  defaultTabId?: string;
  className?: string;
  syncToUrl?: boolean;
  paramName?: string;
  /** Fired when the active tab changes (click or popstate). */
  onTabChange?: (tabId: string) => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = syncToUrl ? searchParams?.get(paramName) : null;
  const firstTabId = tabs[0]?.id ?? "overview";

  const [active, setActive] = useState(() =>
    resolveTabId(tabs, syncToUrl ? urlTab : null, defaultTabId),
  );

  // Keep local selection aligned if the parent remounts with a new deep-link tab.
  const urlSyncKey = `${syncToUrl ? urlTab ?? "" : ""}|${defaultTabId ?? ""}|${firstTabId}`;
  const [syncedKey, setSyncedKey] = useState(urlSyncKey);
  if (urlSyncKey !== syncedKey) {
    setSyncedKey(urlSyncKey);
    const next = resolveTabId(tabs, syncToUrl ? urlTab : null, defaultTabId);
    if (next !== active) setActive(next);
  }

  useEffect(() => {
    if (!syncToUrl) return;
    function onPopState() {
      const params = new URLSearchParams(window.location.search);
      const next = resolveTabId(tabs, params.get(paramName), defaultTabId);
      setActive(next);
      onTabChange?.(next);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [syncToUrl, tabs, paramName, defaultTabId, onTabChange]);

  function selectTab(id: string) {
    if (id === active) return;
    setActive(id);
    if (syncToUrl) {
      writeTabToUrl(pathname, paramName, id, firstTabId);
    }
    onTabChange?.(id);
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
                "shrink-0 rounded-t-[2px] border border-transparent px-3 py-2 text-[12px] font-semibold transition",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]",
                selected
                  ? "border-[var(--issm-line)] border-b-white bg-white text-[var(--issm-brand-dark)]"
                  : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
              onClick={() => selectTab(tab.id)}
            >
              {tab.label}
              {tab.badge !== undefined ? (
                <span className="ml-1.5 rounded-[2px] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--issm-muted)]">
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
