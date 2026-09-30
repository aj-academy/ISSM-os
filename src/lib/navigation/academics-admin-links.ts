import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

export const academicsAdminNavLinks: NavLink[] = [
  { href: academicsPath("/academics/admin"), label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: academicsPath("/academics/admin/academic"), label: "Academic Setup", key: "academic", icon: "◫" },
  { href: academicsPath("/academics/admin/students"), label: "Students", key: "students", icon: "◎" },
  { href: academicsPath("/academics/admin/faculty"), label: "Faculty", key: "faculty", icon: "◉" },
  {
    href: academicsPath("/academics/admin/mappings"),
    label: "Faculty & Subject Mapping",
    key: "mappings",
    icon: "⇄",
  },
  {
    href: academicsPath("/academics/admin/pending-mappings"),
    label: "Pending Assignments",
    key: "pending",
    icon: "⏳",
  },
  { href: academicsPath("/academics/admin/scopes"), label: "Access Scope", key: "scopes", icon: "◈" },
  { href: academicsPath("/academics/admin/timetable"), label: "Timetable", key: "timetable", icon: "▦" },
  { href: academicsPath("/academics/admin/attendance"), label: "Attendance", key: "attendance", icon: "✓" },
  { href: academicsPath("/academics/admin/assessments"), label: "Assessments", key: "assessments", icon: "✎" },
  { href: academicsPath("/academics/admin/marks"), label: "Marks", key: "marks", icon: "＃" },
  { href: academicsPath("/academics/admin/documents"), label: "Documents", key: "documents", icon: "☰" },
  {
    href: academicsPath("/academics/admin/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "※",
  },
  { href: academicsPath("/academics/admin/notifications"), label: "Notifications", key: "notifications", icon: "✉" },
  {
    href: academicsPath("/academics/admin/delivery"),
    label: "Notification Delivery",
    key: "delivery",
    icon: "➤",
  },
  { href: academicsPath("/academics/admin/email"), label: "Email Status", key: "email", icon: "@ " },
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
