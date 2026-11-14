"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdmissionsSidebarSection({
  label,
  open,
  onToggle,
  collapsed = false,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  collapsed?: boolean;
  children: ReactNode;
}) {
  if (collapsed) {
    return <div className="space-y-1">{children}</div>;
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        className="issm-adm-focus-ring flex w-full items-center justify-between rounded-[var(--issm-radius-control)] px-2 py-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)] hover:text-[var(--issm-navy)]"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="issm-adm-truncate-name">{label}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open ? "rotate-0" : "-rotate-90")}
          aria-hidden
        />
      </button>
      {/* Keep links mounted when collapsed for instant soft-nav clicks; prefetch is disabled. */}
      <div className={cn("space-y-0.5", !open && "hidden")} hidden={!open} inert={!open ? true : undefined}>
        {children}
      </div>
    </div>
  );
}
