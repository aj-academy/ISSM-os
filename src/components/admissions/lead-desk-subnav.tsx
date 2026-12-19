"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type LeadDeskSubnavProps = {
  canManageLeadOps?: boolean;
  canBulkImportLeads?: boolean;
  canManageLeads?: boolean;
  /** When set, Add Lead opens the create modal on Lead Desk instead of navigating. */
  onAddLead?: () => void;
  className?: string;
};

function isActivePath(pathname: string, href: string) {
  const pathOnly = href.split("#")[0] || href;
  if (pathOnly === "/admissions/leads") {
    return pathname === "/admissions/leads" || pathname === "/admissions/leads/";
  }
  if (pathOnly === "/admissions/imports") {
    return pathname === "/admissions/imports" || pathname.startsWith("/admissions/imports/");
  }
  return pathname === pathOnly || pathname.startsWith(`${pathOnly}/`);
}

const itemClass =
  "m-0 border-0 bg-transparent p-0 font-sans text-[13px] font-bold no-underline transition-colors";
const idleClass = "text-[#111827] hover:text-[#c93656]";
const activeClass = "text-[#c93656]";

export function LeadDeskSubnav({
  canManageLeadOps = false,
  canBulkImportLeads = false,
  canManageLeads = false,
  onAddLead,
  className,
}: LeadDeskSubnavProps) {
  const pathname = usePathname() || "/admissions/leads";

  const items: Array<
    | { kind: "link"; href: string; label: string; show: boolean }
    | { kind: "action"; label: string; show: boolean }
  > = [
    {
      kind: "action",
      label: "Add Lead",
      show: canManageLeads,
    },
    {
      kind: "link",
      href: "/admissions/leads",
      label: "List Leads",
      show: true,
    },
    {
      kind: "link",
      href: "/admissions/leads/inactive",
      label: "Inactive Leads",
      show: canManageLeadOps,
    },
    {
      kind: "link",
      href: "/admissions/imports",
      label: "Import leads",
      show: canBulkImportLeads || canManageLeadOps,
    },
    {
      kind: "link",
      href: "/admissions/imports#import-history",
      label: "Import history",
      show: canBulkImportLeads || canManageLeadOps,
    },
    {
      kind: "link",
      href: "/admissions/work",
      label: "My works",
      show: true,
    },
  ];

  const visible = items.filter((item) => item.show);

  return (
    <nav
      aria-label="Lead Desk"
      className={cn(
        "lead-desk-subnav -mx-1 flex max-w-full flex-wrap items-center gap-x-0 gap-y-1 overflow-x-auto border-b border-[var(--issm-line)] px-1 pb-2.5",
        className,
      )}
    >
      {visible.map((item, index) => {
        const active =
          item.kind === "link" ? isActivePath(pathname, item.href) : false;
        return (
          <span
            key={item.kind === "link" ? item.href : item.label}
            className="inline-flex items-center"
          >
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
                aria-current={active ? "page" : undefined}
                className={cn(itemClass, active ? activeClass : idleClass)}
              >
                {item.label}
              </Link>
            ) : onAddLead ? (
              <button
                type="button"
                className={cn(itemClass, idleClass, "cursor-pointer")}
                onClick={onAddLead}
              >
                {item.label}
              </button>
            ) : (
              <Link
                href="/admissions/leads?create=1"
                className={cn(itemClass, idleClass)}
              >
                {item.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
