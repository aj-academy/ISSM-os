"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { AdmissionsSidebarNavItem } from "@/components/admissions/nav/sidebar-nav-item";
import { AdmissionsSidebarSection } from "@/components/admissions/nav/sidebar-section";
import { AdmissionsInstitutionContext } from "@/components/admissions/nav/institution-context";
import {
  groupAdmissionsNavLinks,
} from "@/lib/navigation/admissions-nav-model";
import { resolveActiveKey } from "@/lib/navigation/resolve-active-key";
import type { NavLink } from "@/lib/navigation/types";
import { cn } from "@/lib/utils";

const COLLAPSE_KEY = "issm.admissions.premiumSidebarCollapsed";

/**
 * Premium Admissions sidebar presentation.
 * Consumes authorized `NavLink[]` only — does not invent routes.
 * Safe to preview in the design-system showcase while shell swap awaits PR #302.
 */
export function AdmissionsSidebar({
  links,
  current,
  userName,
  roleLabel,
  institutionLabel,
  institutionShortName,
  onNavigate,
  className,
  previewCollapsed,
  embedded = false,
  footer,
}: {
  links: NavLink[];
  current: string;
  userName?: string;
  roleLabel?: string;
  institutionLabel?: string | null;
  institutionShortName?: string | null;
  onNavigate?: () => void;
  className?: string;
  /** Controlled collapse for showcase / tests / shell sync. */
  previewCollapsed?: boolean;
  /** Render as a panel inside IssmAppShell aside (no nested aside element). */
  embedded?: boolean;
  footer?: ReactNode;
}) {
  const pathname = usePathname() || "/admissions/dashboard";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const activeKey = resolveActiveKey(links, current, pathname, search);
  const groups = useMemo(() => groupAdmissionsNavLinks(links), [links]);

  const [storedCollapsed, setStoredCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const collapsed = typeof previewCollapsed === "boolean" ? previewCollapsed : storedCollapsed;

  useEffect(() => {
    if (typeof previewCollapsed === "boolean") return;
    const applyPreference = () => {
      try {
        setStoredCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
      } catch {
        setStoredCollapsed(false);
      }
    };
    const timeoutId = window.setTimeout(applyPreference, 0);
    return () => window.clearTimeout(timeoutId);
  }, [previewCollapsed]);

  useEffect(() => {
    const initial: Record<string, boolean> = {};
    for (const group of groups) {
      initial[group.label] = group.items.some((item) => item.key === activeKey);
    }
    if (!Object.values(initial).some(Boolean) && groups[0]) {
      initial[groups[0].label] = true;
    }
    const id = window.setTimeout(() => setOpenGroups(initial), 0);
    return () => window.clearTimeout(id);
  }, [groups, activeKey]);

  function toggleCollapsed() {
    if (typeof previewCollapsed === "boolean") return;
    setStoredCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  const Root = embedded ? "div" : "aside";

  return (
    <Root
      className={cn(
        "issm-adm-premium-sidebar flex h-full min-h-0 flex-col bg-[var(--issm-surface)]",
        embedded
          ? "w-full border-0"
          : cn(
              "border-r border-[var(--issm-line)]",
              collapsed ? "w-[72px]" : "w-[256px]",
            ),
        className,
      )}
      data-collapsed={collapsed ? "true" : "false"}
      aria-label="Admissions navigation"
    >
      {!embedded ? (
        <>
          <div
            className={cn(
              "flex items-center gap-2 border-b border-[var(--issm-line)] p-3",
              collapsed && "justify-center",
            )}
          >
            <IssmLogo variant="sidebar" className="h-8 w-auto max-w-[120px] shrink-0" />
            {!collapsed ? (
              <div className="min-w-0">
                <p className="m-0 truncate text-[13px] font-bold text-[var(--issm-navy)]">Admissions</p>
                <p className="m-0 truncate text-[10px] text-[var(--issm-muted)]">ISSM College OS</p>
              </div>
            ) : null}
          </div>
          <div
            className={cn(
              "flex items-center border-b border-[var(--issm-line)] px-2 py-1.5",
              collapsed ? "justify-center" : "justify-end",
            )}
          >
            <button
              type="button"
              className="issm-adm-focus-ring inline-flex h-9 w-9 items-center justify-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] text-[var(--issm-muted)] hover:border-[var(--issm-brand)] hover:text-[var(--issm-navy)]"
              aria-pressed={collapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleCollapsed}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden />
              )}
            </button>
          </div>
        </>
      ) : null}

      <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2 scrollbar-hidden">
        {groups.map((group) => (
          <AdmissionsSidebarSection
            key={group.label}
            label={group.label}
            open={openGroups[group.label] ?? true}
            collapsed={collapsed}
            onToggle={() =>
              setOpenGroups((prev) => {
                const currently = prev[group.label] ?? true;
                const next: Record<string, boolean> = {};
                for (const g of groups) next[g.label] = g.label === group.label ? !currently : false;
                return next;
              })
            }
          >
            {group.items.map((link) => (
              <AdmissionsSidebarNavItem
                key={`${link.key}-${link.href}`}
                link={link}
                active={link.key === activeKey}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            ))}
          </AdmissionsSidebarSection>
        ))}
      </nav>

      <div className="border-t border-[var(--issm-line)] p-3">
        {!collapsed && userName ? (
          <div className="mb-2 min-w-0">
            <p className="m-0 truncate text-[11px] font-semibold text-[var(--issm-ink)]">{userName}</p>
            {roleLabel ? (
              <p className="m-0 truncate text-[10px] text-[var(--issm-muted)]">{roleLabel}</p>
            ) : null}
          </div>
        ) : null}
        <AdmissionsInstitutionContext
          institutionLabel={institutionLabel}
          institutionShortName={institutionShortName}
          compact={collapsed}
        />
        {footer}
      </div>
    </Root>
  );
}
