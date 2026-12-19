"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdmissionsNavIcon } from "@/components/layout/admissions-nav-icon";
import { prefetchAdmissionsHref } from "@/lib/navigation/admissions-prefetch";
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
  const router = useRouter();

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
    active
      ? "bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)] ring-1 ring-[var(--issm-brand)]/20"
      : "text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)]",
  );

  if (link.disabled) {
    return (
      <span className={className} title={link.disabledHint ?? link.label} aria-disabled="true">
        {content}
      </span>
    );
  }

  const warmRoute = () => {
    prefetchAdmissionsHref((href) => {
      router.prefetch(href);
    }, link.href);
  };

  return (
    <Link
      href={link.href}
      // Never viewport-prefetch the whole sidebar (RSC storms). Warm on intent only.
      prefetch={false}
      className={className}
      aria-current={active ? "page" : undefined}
      title={collapsed ? link.label : undefined}
      // Hover/focus can fire across many links while the sign-in layout settles.
      // Pointer-down still warms the selected route immediately before navigation.
      onPointerDown={warmRoute}
      onClick={onNavigate}
    >
      {content}
    </Link>
  );
}
