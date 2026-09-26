"use client";

import { useState, type ReactNode } from "react";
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
}: {
  tabs: AdmissionsTabItem[];
  defaultTabId?: string;
  className?: string;
}) {
  const initial = defaultTabId && tabs.some((t) => t.id === defaultTabId) ? defaultTabId : tabs[0]?.id;
  const [active, setActive] = useState(initial);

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
              onClick={() => setActive(tab.id)}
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
