import type { NavLink } from "@/lib/navigation/types";

/** Lucide icon names — Academics Admin sidebar pattern. */
export const globalSuperAdminNavLinks: NavLink[] = [
  {
    href: "/super-admin/dashboard",
    label: "Dashboard",
    key: "dashboard",
    icon: "LayoutDashboard",
    group: "Super Admin",
  },
  {
    href: "/super-admin/admins",
    label: "Module Admins",
    key: "admins",
    icon: "ShieldCheck",
    group: "Platform",
  },
  {
    href: "/super-admin/users",
    label: "Users / Access",
    key: "users",
    icon: "Users",
    group: "Platform",
  },
  {
    href: "/super-admin/data",
    label: "Overview",
    key: "data",
    icon: "ChartNoAxesCombined",
    group: "Data View",
  },
  {
    href: "/super-admin/data/admissions",
    label: "Admissions Data",
    key: "data-admissions",
    icon: "ClipboardList",
    group: "Data View",
  },
  {
    href: "/super-admin/data/academics",
    label: "Academics Data",
    key: "data-academics",
    icon: "GraduationCap",
    group: "Data View",
  },
  {
    href: "/super-admin/data/placements",
    label: "Placement Data",
    key: "data-placements",
    icon: "BriefcaseBusiness",
    group: "Data View",
  },
  {
    href: "/super-admin/storage",
    label: "Storage",
    key: "storage",
    icon: "FolderOpen",
    group: "Storage",
  },
  {
    href: "/super-admin/roles",
    label: "Roles & Permissions",
    key: "roles",
    icon: "IdCard",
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
