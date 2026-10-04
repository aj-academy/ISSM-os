import type { NavLink } from "@/lib/navigation/types";

export const globalSuperAdminNavLinks: NavLink[] = [
  { href: "/super-admin/dashboard", label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: "/super-admin/users", label: "Users", key: "users", icon: "◎" },
  { href: "/super-admin/modules", label: "Modules", key: "modules", icon: "◫" },
  { href: "/super-admin/module-access", label: "Module Access", key: "module-access", icon: "⇄" },
  { href: "/super-admin/admins", label: "Admins", key: "admins", icon: "◉" },
  { href: "/super-admin/roles", label: "Roles", key: "roles", icon: "◈" },
  { href: "/super-admin/permissions", label: "Permissions", key: "permissions", icon: "▦" },
  { href: "/super-admin/audit", label: "Audit", key: "audit", icon: "✉" },
  { href: "/super-admin/deleted-leads", label: "Deleted Leads", key: "deleted-leads", icon: "⌫" },
  { href: "/super-admin/settings", label: "Settings", key: "settings", icon: "⚙" },
];
