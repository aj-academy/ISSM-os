"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AdmissionsNavIcon } from "@/components/layout/admissions-nav-icon";
import type { NavLink } from "@/lib/navigation/types";
import { placementOperationalHref } from "@/lib/placement/operational-nav";
import { cn } from "@/lib/utils";

function matchesLink(link: NavLink, pathname: string, search: string) {
  const [linkPath, linkQuery = ""] = link.href.split("?");
  const base = linkPath ?? link.href;
  const onPath = pathname === base || pathname.startsWith(`${base}/`);
  if (!onPath) return false;
  if (!linkQuery) return pathname === base || pathname.startsWith(`${base}/`);
  const expected = new URLSearchParams(linkQuery);
  const actual = new URLSearchParams(search);
  for (const [key, value] of expected.entries()) {
    if (actual.get(key) !== value) return false;
  }
  return true;
}

function resolveActiveKey(links: NavLink[], current: string, pathname: string, search: string) {
  // Prefer URL match so a persistent layout shell can keep a stable sidebarCurrent prop
  // while the highlighted item follows navigation.
  const queryMatch = links.find(
    (l) => l.href.includes("?") && matchesLink(l, pathname, search),
  );
  if (queryMatch) return queryMatch.key;
  const pathMatches = links.filter(
    (l) => !l.href.includes("?") && matchesLink(l, pathname, search),
  );
  if (pathMatches.length > 0) {
    pathMatches.sort((a, b) => b.href.length - a.href.length);
    return pathMatches[0]!.key;
  }
  if (links.some((l) => l.key === current)) return current;
  return current;
}

export function IssmSidebarNav({
  links,
  current,
  collapsed = false,
  onNavigate,
}: {
  links: NavLink[];
  current: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const activeKey = resolveActiveKey(links, current, pathname, search);
  const hasGroups = links.some((link) => link.group);
  const useLucide = links.some((l) => Boolean(l.icon && l.icon.length > 2));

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
    return (
      <Link
        key={`${link.key}-${link.href}`}
        href={href}
        className={cn("issm-nav-btn", active && "issm-nav-btn-active")}
        aria-current={active ? "page" : undefined}
        title={collapsed ? link.label : undefined}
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

  const groups: { label: string; items: NavLink[] }[] = [];
  for (const link of links) {
    const label = link.group ?? "Menu";
    const existing = groups.find((g) => g.label === label);
    if (existing) existing.items.push(link);
    else groups.push({ label, items: [link] });
  }

  return (
    <nav className="mt-2 flex flex-col gap-3" aria-label="Module navigation">
      {groups.map((group) => (
        <div key={group.label} className="issm-nav-group">
          {!collapsed ? <p className="issm-nav-group-label">{group.label}</p> : null}
          <div className="flex flex-col">{group.items.map(renderLink)}</div>
        </div>
      ))}
    </nav>
  );
}
