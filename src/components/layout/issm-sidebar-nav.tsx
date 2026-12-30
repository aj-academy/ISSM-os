"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { AdmissionsNavIcon } from "@/components/layout/admissions-nav-icon";
import { resolveActiveKey } from "@/lib/navigation/resolve-active-key";
import type { NavLink } from "@/lib/navigation/types";
import { placementOperationalHref } from "@/lib/placement/operational-nav";
import { cn } from "@/lib/utils";

const GROUP_STATE_KEY = "issm.academics.sidebarGroups";

function readGroupState(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(GROUP_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, boolean>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeGroupState(next: Record<string, boolean>) {
  try {
    window.localStorage.setItem(GROUP_STATE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function IssmSidebarNav({
  links,
  current,
  collapsed = false,
  onNavigate,
  accordionGroups = false,
  exclusiveGroups = false,
}: {
  links: NavLink[];
  current: string;
  collapsed?: boolean;
  onNavigate?: () => void;
  /** When true, group headings expand/collapse their child links. */
  accordionGroups?: boolean;
  /** Only one group stays open, so a fixed sidebar does not need its own scroll. */
  exclusiveGroups?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const activeKey = resolveActiveKey(links, current, pathname, search);
  const intentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchedAtRef = useRef(new Map<string, number>());
  useEffect(() => {
    return () => {
      if (intentTimerRef.current) clearTimeout(intentTimerRef.current);
    };
  }, []);
  function cancelNavIntent() {
    if (intentTimerRef.current) {
      clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
  }
  function scheduleNavIntent(href: string, active: boolean) {
    if (active || !href.startsWith("/academics")) return;
    cancelNavIntent();
    intentTimerRef.current = setTimeout(() => {
      intentTimerRef.current = null;
      const now = Date.now();
      const last = prefetchedAtRef.current.get(href) ?? 0;
      if (now - last < 30_000) return;
      prefetchedAtRef.current.set(href, now);
      router.prefetch(href);
    }, 120);
  }
  const hasGroups = links.some((link) => link.group);
  const useLucide = links.some((l) => Boolean(l.icon && l.icon.length > 2));

  const groups = useMemo(() => {
    const next: { label: string; items: NavLink[] }[] = [];
    for (const link of links) {
      if (link.pinned) continue;
      const label = link.group ?? "Menu";
      const existing = next.find((g) => g.label === label);
      if (existing) existing.items.push(link);
      else next.push({ label, items: [link] });
    }
    return next;
  }, [links]);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!accordionGroups || !hasGroups) return;
    const stored = exclusiveGroups ? {} : readGroupState();
    const initial: Record<string, boolean> = {};
    for (const group of groups) {
      const hasActive = group.items.some((item) => item.key === activeKey);
      if (exclusiveGroups) initial[group.label] = hasActive;
      else if (hasActive) initial[group.label] = true;
      else if (group.label in stored) initial[group.label] = stored[group.label]!;
      else initial[group.label] = true;
    }
    if (exclusiveGroups && !Object.values(initial).some(Boolean) && groups[0]) {
      initial[groups[0].label] = true;
    }
    const timeoutId = window.setTimeout(() => setOpenGroups(initial), 0);
    return () => window.clearTimeout(timeoutId);
  }, [accordionGroups, exclusiveGroups, hasGroups, groups, activeKey]);

  function toggleGroup(label: string) {
    setOpenGroups((prev) => {
      const currentlyOpen = prev[label] ?? !exclusiveGroups;
      if (exclusiveGroups) {
        const next: Record<string, boolean> = {};
        for (const group of groups) next[group.label] = group.label === label ? !currentlyOpen : false;
        return next;
      }
      const next = { ...prev, [label]: !currentlyOpen };
      writeGroupState(next);
      return next;
    });
  }

  function renderLink(link: NavLink) {
    const active = link.key === activeKey;
    if (link.disabled) {
      return (
        <span
          key={`${link.key}-${link.href}`}
          className="issm-nav-btn issm-nav-btn-disabled"
          title={link.disabledHint ?? link.label}
          aria-disabled="true"
        >
          <span className="issm-nav-ico" aria-hidden>
            {useLucide ? <AdmissionsNavIcon name={link.icon} /> : (link.icon ?? "•")}
          </span>
          {collapsed ? (
            <>
              <span className="sr-only">{link.label}</span>
              <span className="issm-nav-tip" aria-hidden>
                {link.label}
              </span>
            </>
          ) : (
            <span className="min-w-0">
              <span className="block truncate">{link.label}</span>
              {link.disabledHint ? (
                <span className="block truncate text-[9px] font-medium text-[var(--issm-muted)]">
                  {link.disabledHint}
                </span>
              ) : null}
            </span>
          )}
        </span>
      );
    }
    const href = placementOperationalHref(link.key, pathname, search) ?? link.href;
    const warmRoute = () => {
      // Intent-only warm — Link prefetch={true} on mounted sidebar groups storms RSC.
      router.prefetch(href);
    };
    return (
      <Link
        key={`${link.key}-${link.href}`}
        href={href}
        prefetch={false}
        className={cn("issm-nav-btn", active && "issm-nav-btn-active")}
        aria-current={active ? "page" : undefined}
        title={collapsed ? link.label : undefined}
        onMouseEnter={href.startsWith("/academics") ? () => scheduleNavIntent(href, active) : warmRoute}
        onFocus={href.startsWith("/academics") ? () => scheduleNavIntent(href, active) : warmRoute}
        onPointerDown={warmRoute}
        onMouseLeave={cancelNavIntent}
        onBlur={cancelNavIntent}
        onClick={() => onNavigate?.()}
      >
        <span className="issm-nav-ico" aria-hidden>
          {useLucide ? <AdmissionsNavIcon name={link.icon} /> : (link.icon ?? "•")}
        </span>
        {collapsed ? (
          <>
            <span className="sr-only">{link.label}</span>
            <span className="issm-nav-tip" aria-hidden>
              {link.label}
            </span>
          </>
        ) : (
          link.label
        )}
      </Link>
    );
  }

  if (!hasGroups) {
    return (
      <nav className="mt-3 flex flex-col" aria-label="Module navigation">
        {links.map(renderLink)}
      </nav>
    );
  }

  return (
    <nav className="mt-2 flex flex-col gap-2" aria-label="Module navigation">
      {links.filter((link) => link.pinned).map(renderLink)}
      {groups.map((group) => {
        const open = collapsed ? true : (openGroups[group.label] ?? !exclusiveGroups);
        const panelId = `issm-nav-group-${group.label.replace(/\s+/g, "-").toLowerCase()}`;
        return (
          <div key={group.label} className="issm-nav-group">
            {!collapsed ? (
              accordionGroups ? (
                <button
                  type="button"
                  className="issm-nav-group-toggle"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => toggleGroup(group.label)}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 transition-transform",
                      open ? "rotate-0" : "-rotate-90",
                    )}
                    aria-hidden
                  />
                </button>
              ) : (
                <p className="issm-nav-group-label">{group.label}</p>
              )
            ) : null}
            <div
              id={panelId}
              className={cn("flex flex-col", !open && "hidden")}
              hidden={!open}
              inert={!open ? true : undefined}
            >
              {group.items.map(renderLink)}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
