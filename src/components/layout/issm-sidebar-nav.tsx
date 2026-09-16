"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavLink } from "@/lib/navigation/types";
import { cn } from "@/lib/utils";

export function IssmSidebarNav({
  links,
  current,
}: {
  links: NavLink[];
  current: string;
}) {
  const pathname = usePathname();

  return (
    <nav className="mt-3 flex flex-col">
      {links.map((link) => {
        const active =
          current === link.key ||
          (link.key !== "dashboard" && pathname.startsWith(link.href));
        return (
          <Link
            key={`${link.key}-${link.href}`}
            href={link.href}
            className={cn(
              "issm-nav-btn",
              active && "issm-nav-btn-active",
            )}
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
