"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavLink } from "@/lib/navigation/types";
import { cn } from "@/lib/utils";

function linkActive(link: NavLink, current: string, pathname: string) {
  if (current === link.key) return true;
  if (link.key === "dashboard") {
    return false;
  }
  if (link.key === "follow-ups" || link.key === "leads") {
    // Prefer explicit sidebarCurrent from the page (handles queue deep-links).
    return false;
  }
  const base = link.href.split("?")[0] ?? link.href;
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function IssmSidebarNav({
  links,
  current,
}: {
  links: NavLink[];
  current: string;
}) {
  const pathname = usePathname();
  const hasGroups = links.some((link) => link.group);

  if (!hasGroups) {
    return (
      <nav className="mt-3 flex flex-col" aria-label="Module navigation">
        {links.map((link) => {
          const active = linkActive(link, current, pathname);
          return (
            <Link
              key={`${link.key}-${link.href}`}
              href={link.href}
              className={cn("issm-nav-btn", active && "issm-nav-btn-active")}
              aria-current={active ? "page" : undefined}
            >
              <span className="issm-nav-ico" aria-hidden>
                {link.icon ?? "•"}
              </span>
              {link.label}
            </Link>
          );
        })}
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
          <p className="issm-nav-group-label">{group.label}</p>
          <div className="flex flex-col">
            {group.items.map((link) => {
              const active = linkActive(link, current, pathname);
              if (link.disabled) {
                return (
                  <span
                    key={`${link.key}-${link.href}`}
                    className="issm-nav-btn issm-nav-btn-disabled"
                    title={link.disabledHint}
                    aria-disabled="true"
                  >
                    <span className="issm-nav-ico" aria-hidden>
                      {link.icon ?? "•"}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">{link.label}</span>
                      {link.disabledHint ? (
                        <span className="block truncate text-[9px] font-medium text-[var(--issm-muted)]">
                          {link.disabledHint}
                        </span>
                      ) : null}
                    </span>
                  </span>
                );
              }
              return (
                <Link
                  key={`${link.key}-${link.href}`}
                  href={link.href}
                  className={cn("issm-nav-btn", active && "issm-nav-btn-active")}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="issm-nav-ico" aria-hidden>
                    {link.icon ?? "•"}
                  </span>
                  {link.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
