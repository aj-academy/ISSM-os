import type { NavLink } from "@/lib/navigation/types";

/** Lucide icon names — same pattern as Academics Admin sidebar. */
export const globalSuperAdminNavLinks: NavLink[] = [
  {
    href: "/super-admin/dashboard",
    label: "Dashboard",
    key: "dashboard",
    icon: "LayoutDashboard",
    group: "Super Admin",
  },
  {
    href: "/super-admin/users",
    label: "Users / Staff",
    key: "users",
    icon: "Users",
    group: "Platform",
  },
  {
    href: "/super-admin/module-access",
    label: "Module Access",
    key: "module-access",
    icon: "KeyRound",
    group: "Platform",
  },
  {
    href: "/super-admin/admins",
    label: "Admins",
    key: "admins",
    icon: "ShieldCheck",
    group: "Platform",
  },
  {
    href: "/super-admin/roles",
    label: "Roles",
    key: "roles",
    icon: "IdCard",
    group: "Governance",
  },
  {
    href: "/super-admin/permissions",
    label: "Permissions",
    key: "permissions",
    icon: "Lock",
    group: "Governance",
  },
  {
    href: "/super-admin/audit",
    label: "Audit",
    key: "audit",
    icon: "ScrollText",
    group: "Governance",
  },
  {
    href: "/super-admin/modules",
    label: "Modules",
    key: "modules",
    icon: "Boxes",
    group: "System",
  },
  {
    href: "/super-admin/deleted-leads",
    label: "Deleted Leads",
    key: "deleted-leads",
    icon: "Trash2",
    group: "System",
  },
];
