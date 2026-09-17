import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

export const academicsAdminNavLinks: NavLink[] = [
  { href: academicsPath("/academics/admin"), label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: academicsPath("/academics/admin/academic"), label: "Academic Masters", key: "academic", icon: "◫" },
  { href: academicsPath("/academics/admin/students"), label: "Students", key: "students", icon: "◎" },
  { href: academicsPath("/academics/admin/faculty"), label: "Faculty", key: "faculty", icon: "◉" },
  { href: academicsPath("/academics/admin/mappings"), label: "Mappings", key: "mappings", icon: "⇄" },
  { href: academicsPath("/academics/admin/pending-mappings"), label: "Pending Mappings", key: "pending", icon: "⏳" },
  { href: academicsPath("/academics/admin/scopes"), label: "Scopes", key: "scopes", icon: "◈" },
  { href: academicsPath("/academics/admin/timetable"), label: "Timetable", key: "timetable", icon: "▦" },
  { href: academicsPath("/academics/admin/notifications"), label: "Notifications", key: "notifications", icon: "✉" },
  { href: academicsPath("/academics/admin/delivery"), label: "Delivery", key: "delivery", icon: "➤" },
  { href: academicsPath("/academics/admin/email"), label: "Email", key: "email", icon: "@ " },
  {
    href: academicsPath("/academics/admin/placement/companies"),
    label: "Companies",
    key: "placement-companies",
    icon: "▣",
  },
  {
    href: academicsPath("/academics/admin/placement/drives"),
    label: "Drives",
    key: "placement-drives",
    icon: "▶",
  },
];

/** @deprecated Use academicsAdminNavLinks */
export const superAdminNavLinks = academicsAdminNavLinks;
