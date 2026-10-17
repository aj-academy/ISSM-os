"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const DATA_NAV = [
  { href: "/super-admin/data", label: "Overview", match: "exact" as const },
  { href: "/super-admin/data/admissions", label: "Admissions", match: "prefix" as const },
  { href: "/super-admin/data/academics", label: "Academics", match: "prefix" as const },
  { href: "/super-admin/data/placements", label: "Placements", match: "prefix" as const },
] as const;

function isActive(pathname: string, href: string, match: "exact" | "prefix") {
  if (match === "exact") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Sub-navigation for Super Admin Data Oversight workspace.
 */
export function DataWorkspaceNav({ className }: { className?: string }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Data workspace"
      className={cn(
        "flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1",
        className,
      )}
      data-testid="data-workspace-nav"
    >
      {DATA_NAV.map((item) => {
        const active = isActive(pathname, item.href, item.match);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm transition-colors",
              active
                ? "bg-secondary font-medium text-foreground"
                : "text-muted-foreground hover:bg-secondary/50",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
