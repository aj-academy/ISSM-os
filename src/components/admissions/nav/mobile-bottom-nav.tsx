"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { AdmissionsNavIcon } from "@/components/layout/admissions-nav-icon";
import {
  compactAdmissionsNavLabel,
  selectAdmissionsBottomNavItems,
} from "@/lib/navigation/admissions-nav-model";
import { prefetchAdmissionsHref } from "@/lib/navigation/admissions-prefetch";
import { resolveActiveKey } from "@/lib/navigation/resolve-active-key";
import type { NavLink } from "@/lib/navigation/types";
import { cn } from "@/lib/utils";

/**
 * Role-aware mobile bottom navigation.
 * Destinations are filtered from authorized sidebar links; never invents dead shortcuts.
 */
export function AdmissionsMobileBottomNav({
  links,
  current,
  onMore,
  className,
}: {
  links: NavLink[];
  current: string;
  onMore: () => void;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname() || "/admissions/dashboard";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const activeKey = resolveActiveKey(links, current, pathname, search);
  const items = selectAdmissionsBottomNavItems(links);

  return (
    <nav
      className={cn("issm-adm-mobile-bottom-nav", className)}
      aria-label="Admissions quick navigation"
      data-testid="admissions-mobile-bottom-nav"
    >
      <ul className="m-0 flex list-none items-stretch justify-between gap-1 p-0">
        {items.map((item) => {
          if (item.kind === "more") {
            return (
              <li key="more" className="min-w-0 flex-1">
                <button
                  type="button"
                  className="issm-adm-focus-ring flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-[var(--issm-radius-control)] px-1 text-[10px] font-semibold text-[var(--issm-muted)] hover:text-[var(--issm-navy)]"
                  onClick={onMore}
                  aria-label="Open full navigation menu"
                >
                  <MoreHorizontal className="h-5 w-5" aria-hidden />
                  <span className="issm-adm-truncate-name max-w-full">More</span>
                </button>
              </li>
            );
          }

          const active = item.link.key === activeKey;
          const label = compactAdmissionsNavLabel(item.link);
          return (
            <li key={item.link.key} className="min-w-0 flex-1">
              <Link
                href={item.link.href}
                prefetch={false}
                onMouseEnter={() =>
                  prefetchAdmissionsHref((href) => {
                    router.prefetch(href);
                  }, item.link.href)
                }
                onFocus={() =>
                  prefetchAdmissionsHref((href) => {
                    router.prefetch(href);
                  }, item.link.href)
                }
                onPointerDown={() =>
                  prefetchAdmissionsHref((href) => {
                    router.prefetch(href);
                  }, item.link.href)
                }
                className={cn(
                  "issm-adm-focus-ring flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-[var(--issm-radius-control)] px-1 text-[10px] font-semibold no-underline",
                  active
                    ? "text-[var(--issm-brand-dark)]"
                    : "text-[var(--issm-muted)] hover:text-[var(--issm-navy)]",
                )}
                aria-current={active ? "page" : undefined}
                title={item.link.label}
              >
                <AdmissionsNavIcon name={item.link.icon} className="h-5 w-5" />
                <span className="issm-adm-truncate-name max-w-full">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
