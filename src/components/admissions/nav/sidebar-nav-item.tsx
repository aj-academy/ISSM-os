"use client";

import Link from "next/link";
import { flushSync } from "react-dom";
import { useState } from "react";
import { AdmissionsNavIcon } from "@/components/layout/admissions-nav-icon";
import type { NavLink } from "@/lib/navigation/types";
import { cn } from "@/lib/utils";

export function AdmissionsSidebarNavItem({
  link,
  active,
  collapsed = false,
  onNavigate,
}: {
  link: NavLink;
  active: boolean;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const [clickedPending, setClickedPending] = useState(false);
  // Once the route commits (`active`), pending styling drops without an effect reset.
  const pending = clickedPending && !active;

  const content = (
    <>
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden>
        <AdmissionsNavIcon name={link.icon} className="h-4 w-4" />
      </span>
      {collapsed ? (
        <span className="sr-only">{link.label}</span>
      ) : (
        <span className="issm-adm-truncate-name min-w-0 flex-1 text-left">{link.label}</span>
      )}
    </>
  );

  const className = cn(
    "issm-adm-focus-ring flex min-h-11 w-full items-center gap-2.5 rounded-[var(--issm-radius-control)] px-2.5 text-[13px] font-semibold transition-colors",
    collapsed && "justify-center px-0",
    link.disabled && "cursor-not-allowed opacity-50",
    active || pending
      ? "bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)] ring-1 ring-[var(--issm-brand)]/20"
      : "text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)]",
    pending && "opacity-90",
  );

  if (link.disabled) {
    return (
      <span className={className} title={link.disabledHint ?? link.label} aria-disabled="true">
        {content}
      </span>
    );
  }

  return (
    <Link
      href={link.href}
      // Admissions keeps closed-group links mounted for a11y; default App Router
      // prefetch then storms sibling RSC payloads and contends with the clicked route.
      prefetch={false}
      className={className}
      aria-current={active ? "page" : undefined}
      aria-busy={pending || undefined}
      title={collapsed ? link.label : undefined}
      onClick={() => {
        flushSync(() => {
          setClickedPending(true);
        });
        onNavigate?.();
      }}
    >
      {content}
    </Link>
  );
}
