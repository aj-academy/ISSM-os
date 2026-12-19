"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type AcademicsDeskSubnavLinkItem = {
  kind: "link";
  href: string;
  label: string;
  show?: boolean;
  /** Exact path match only (default: path or nested under href). */
  exact?: boolean;
  /** When set, overrides pathname-based active detection (e.g. query-tab routes). */
  active?: boolean;
};

export type AcademicsDeskSubnavActionItem = {
  kind: "action";
  label: string;
  show?: boolean;
  onClick?: () => void;
  /** Optional single-target intent prefetch (hover/focus) for soft tabs. */
  onIntent?: () => void;
  /** Soft subsection tabs (Setup) mark the active action without a full route remount. */
  active?: boolean;
};

export type AcademicsDeskSubnavItem =
  | AcademicsDeskSubnavLinkItem
  | AcademicsDeskSubnavActionItem;

function isActivePath(pathname: string, href: string, exact?: boolean) {
  const cleanHref = href.split("?")[0] || href;
  if (exact) {
    return pathname === cleanHref || pathname === `${cleanHref}/`;
  }
  if (pathname === cleanHref || pathname === `${cleanHref}/`) return true;
  return pathname.startsWith(`${cleanHref}/`);
}

const itemClass =
  "m-0 border-0 bg-transparent p-0 font-sans text-[13px] font-bold no-underline transition-colors";
const idleClass = "text-[#111827] hover:text-[#c93656]";
const activeClass = "text-[#c93656]";
const INTENT_DEBOUNCE_MS = 120;
const INTENT_COOLDOWN_MS = 30_000;

/**
 * Exact Lead Desk horizontal action navigation:
 * text links, pipe dividers, pink active, compact bottom border.
 * Disables automatic viewport Link prefetching to prevent repeated RSC traffic during pagination,
 * using single-target hover/focus intent prefetch instead.
 */
export function AcademicsDeskSubnav({
  items,
  ariaLabel,
  className,
}: {
  items: readonly AcademicsDeskSubnavItem[];
  ariaLabel: string;
  className?: string;
}) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const intentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchedAtRef = useRef(new Map<string, number>());
  const visible = items.filter((item) => item.show !== false);

  useEffect(() => {
    return () => {
      if (intentTimerRef.current) clearTimeout(intentTimerRef.current);
    };
  }, []);

  function cancelIntent() {
    if (intentTimerRef.current) {
      clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
  }

  function scheduleIntent(active: boolean, item: AcademicsDeskSubnavItem) {
    if (active) return;
    cancelIntent();
    intentTimerRef.current = setTimeout(() => {
      intentTimerRef.current = null;
      if (item.kind === "link") {
        const now = Date.now();
        const last = prefetchedAtRef.current.get(item.href) ?? 0;
        if (now - last < INTENT_COOLDOWN_MS) return;
        prefetchedAtRef.current.set(item.href, now);
        router.prefetch(item.href);
      } else {
        item.onIntent?.();
      }
    }, INTENT_DEBOUNCE_MS);
  }

  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        "academics-desk-subnav -mx-1 flex max-w-full flex-wrap items-center gap-x-0 gap-y-1 overflow-x-auto border-b border-[var(--issm-line)] px-1 pb-2.5",
        className,
      )}
    >
      {visible.map((item, index) => {
        const active =
          item.kind === "link"
            ? typeof item.active === "boolean"
              ? item.active
              : isActivePath(pathname, item.href, item.exact)
            : Boolean(item.active);
        const key = item.kind === "link" ? `${item.href}-${item.label}` : item.label;
        return (
          <span key={key} className="inline-flex items-center">
            {index > 0 ? (
              <span
                aria-hidden
                className="mx-2.5 select-none text-[13px] font-bold text-[#111827]/35"
              >
                |
              </span>
            ) : null}
            {item.kind === "link" ? (
              <Link
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                onMouseEnter={() => scheduleIntent(active, item)}
                onFocus={() => scheduleIntent(active, item)}
                onMouseLeave={cancelIntent}
                onBlur={cancelIntent}
                className={cn(itemClass, active ? activeClass : idleClass)}
              >
                {item.label}
              </Link>
            ) : (
              <button
                type="button"
                aria-current={active ? "page" : undefined}
                onMouseEnter={() => scheduleIntent(active, item)}
                onFocus={() => scheduleIntent(active, item)}
                onMouseLeave={cancelIntent}
                onBlur={cancelIntent}
                className={cn(itemClass, active ? activeClass : idleClass, "cursor-pointer")}
                onClick={item.onClick}
              >
                {item.label}
              </button>
            )}
          </span>
        );
      })}
    </nav>
  );
}
