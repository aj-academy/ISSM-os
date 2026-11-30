"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { AdmissionsSidebarNavItem } from "@/components/admissions/nav/sidebar-nav-item";
import { AdmissionsInstitutionContext } from "@/components/admissions/nav/institution-context";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { groupAdmissionsNavLinks } from "@/lib/navigation/admissions-nav-model";
import { resolveActiveKey } from "@/lib/navigation/resolve-active-key";
import type { NavLink } from "@/lib/navigation/types";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Full authorized mobile menu ("More").
 * Focus restore + Escape; uses existing authorized link set only.
 */
export function AdmissionsMobileNavDrawer({
  open,
  onClose,
  links,
  current,
  userName,
  roleLabel,
  institutionLabel,
  institutionShortName,
}: {
  open: boolean;
  onClose: () => void;
  links: NavLink[];
  current: string;
  userName?: string;
  roleLabel?: string;
  institutionLabel?: string | null;
  institutionShortName?: string | null;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const pathname = usePathname() || "/admissions/dashboard";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const activeKey = resolveActiveKey(links, current, pathname, search);
  const groups = groupAdmissionsNavLinks(links);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = panelRef.current?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    focusable?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      previouslyFocused.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70]" role="presentation">
      <button
        type="button"
        className="absolute inset-0 bg-[var(--issm-ink)]/40"
        aria-label="Dismiss navigation overlay"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "absolute inset-y-0 left-0 flex w-[min(300px,86vw)] flex-col bg-[var(--issm-surface)] shadow-[var(--issm-shadow)]",
          "pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(10px,env(safe-area-inset-left))]",
        )}
      >
        <header className="flex items-start justify-between gap-2 border-b border-[var(--issm-line)] px-3 py-3">
          <div className="min-w-0">
            <IssmLogo variant="sidebar" className="mb-2 h-8 w-auto max-w-[140px]" />
            <h2 id={titleId} className="m-0 text-[14px] font-bold text-[var(--issm-navy)]">
              Admissions
            </h2>
            <p className="m-0 text-[11px] text-[var(--issm-muted)]">ISSM College OS</p>
          </div>
          <button
            type="button"
            className="issm-adm-focus-ring inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] text-[var(--issm-navy)] transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)] hover:text-[var(--issm-brand)] active:border-[var(--issm-brand)] active:bg-[var(--issm-brand)] active:text-white"
            aria-label="Close navigation"
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
          {groups.map((group) => (
            <section key={group.label} className="mb-4">
              <h3 className="m-0 px-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                {group.label}
              </h3>
              <div className="space-y-0.5">
                {group.items.map((link) => (
                  <AdmissionsSidebarNavItem
                    key={`${link.key}-${link.href}`}
                    link={link}
                    active={link.key === activeKey}
                    onNavigate={onClose}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>

        <footer className="border-t border-[var(--issm-line)] px-3 py-3">
          {userName ? (
            <p className="m-0 truncate text-[12px] font-semibold text-[var(--issm-ink)]">{userName}</p>
          ) : null}
          {roleLabel ? (
            <p className="m-0 truncate text-[11px] text-[var(--issm-muted)]">{roleLabel}</p>
          ) : null}
          <div className="mt-2">
            <AdmissionsInstitutionContext
              institutionLabel={institutionLabel}
              institutionShortName={institutionShortName}
            />
          </div>
          {/* Shell hamburger is suppressed on Admissions mobile; sign-out must live in More. */}
          <div className="mt-3">
            <SignOutButton />
          </div>
        </footer>
      </div>
    </div>
  );
}
