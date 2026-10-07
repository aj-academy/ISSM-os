import type { NavLink } from "@/lib/navigation/types";

export const globalSuperAdminNavLinks: NavLink[] = [
  { href: "/super-admin/dashboard", label: "Dashboard", key: "dashboard", icon: "⌂", group: "Super Admin" },
  { href: "/super-admin/users", label: "Users / Staff", key: "users", icon: "◎", group: "Platform" },
  { href: "/super-admin/module-access", label: "Module Access", key: "module-access", icon: "⇄", group: "Platform" },
  { href: "/super-admin/admins", label: "Admins", key: "admins", icon: "◉", group: "Platform" },
  { href: "/super-admin/roles", label: "Roles", key: "roles", icon: "◈", group: "Governance" },
  { href: "/super-admin/permissions", label: "Permissions", key: "permissions", icon: "▦", group: "Governance" },
  { href: "/super-admin/audit", label: "Audit", key: "audit", icon: "✉", group: "Governance" },
  { href: "/super-admin/deleted-leads", label: "Deleted Leads", key: "deleted-leads", icon: "⌫", group: "Governance" },
  { href: "/super-admin/modules", label: "Modules", key: "modules", icon: "◫", group: "System" },
  { href: "/super-admin/settings", label: "Settings", key: "settings", icon: "⚙", group: "System" },
];
