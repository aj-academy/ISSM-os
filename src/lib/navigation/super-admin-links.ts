import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

export const superAdminNavLinks: NavLink[] = [
  { href: academicsPath("/academics/super-admin"), label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: academicsPath("/academics/super-admin/academic"), label: "Academic Masters", key: "academic", icon: "◫" },
  { href: academicsPath("/academics/super-admin/students"), label: "Students", key: "students", icon: "◎" },
  { href: academicsPath("/academics/super-admin/faculty"), label: "Faculty", key: "faculty", icon: "◉" },
  { href: academicsPath("/academics/super-admin/mappings"), label: "Mappings", key: "mappings", icon: "⇄" },
  { href: academicsPath("/academics/super-admin/pending-mappings"), label: "Pending Mappings", key: "pending", icon: "⏳" },
  { href: academicsPath("/academics/super-admin/scopes"), label: "Scopes", key: "scopes", icon: "◈" },
  { href: academicsPath("/academics/super-admin/timetable"), label: "Timetable", key: "timetable", icon: "▦" },
  { href: academicsPath("/academics/super-admin/notifications"), label: "Notifications", key: "notifications", icon: "✉" },
  { href: academicsPath("/academics/super-admin/delivery"), label: "Delivery", key: "delivery", icon: "➤" },
  { href: academicsPath("/academics/super-admin/email"), label: "Email", key: "email", icon: "@ " },
  {
    href: academicsPath("/academics/super-admin/placement/companies"),
    label: "Companies",
    key: "placement-companies",
    icon: "▣",
  },
  {
    href: academicsPath("/academics/super-admin/placement/drives"),
    label: "Drives",
    key: "placement-drives",
    icon: "▶",
  },
];
