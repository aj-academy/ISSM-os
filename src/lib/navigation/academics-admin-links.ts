import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

export const academicsAdminNavLinks: NavLink[] = [
  { href: academicsPath("/academics/admin"), label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: academicsPath("/academics/admin/academic"), label: "Academic Setup", key: "academic", icon: "School" },
  { href: academicsPath("/academics/admin/students"), label: "Students", key: "students", icon: "GraduationCap" },
  { href: academicsPath("/academics/admin/faculty"), label: "Faculty", key: "faculty", icon: "UsersRound" },
  {
    href: academicsPath("/academics/admin/mappings"),
    label: "Faculty & Subject Mapping",
    key: "mappings",
    icon: "Network",
  },
  {
    href: academicsPath("/academics/admin/pending-mappings"),
    label: "Pending Assignments",
    key: "pending",
    icon: "ListTodo",
  },
  { href: academicsPath("/academics/admin/scopes"), label: "Access Scope", key: "scopes", icon: "Shield" },
  { href: academicsPath("/academics/admin/timetable"), label: "Timetable", key: "timetable", icon: "CalendarDays" },
  { href: academicsPath("/academics/admin/attendance"), label: "Attendance", key: "attendance", icon: "ClipboardCheck" },
  { href: academicsPath("/academics/admin/assessments"), label: "Assessments", key: "assessments", icon: "FileCheck2" },
  { href: academicsPath("/academics/admin/marks"), label: "Marks", key: "marks", icon: "ChartNoAxesColumnIncreasing" },
  { href: academicsPath("/academics/admin/documents"), label: "Documents", key: "documents", icon: "FolderOpen" },
  {
    href: academicsPath("/academics/admin/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "Megaphone",
  },
  { href: academicsPath("/academics/admin/notifications"), label: "Notifications", key: "notifications", icon: "Bell" },
  {
    href: academicsPath("/academics/admin/delivery"),
    label: "Notification Delivery",
    key: "delivery",
    icon: "Send",
  },
  { href: academicsPath("/academics/admin/email"), label: "Email Status", key: "email", icon: "Mail" },
  {
    href: academicsPath("/academics/admin/placement/companies"),
    label: "Companies",
    key: "placement-companies",
    icon: "Building2",
  },
  {
    href: academicsPath("/academics/admin/placement/drives"),
    label: "Drives",
    key: "placement-drives",
    icon: "BriefcaseBusiness",
  },
];

/** @deprecated Use academicsAdminNavLinks */
export const superAdminNavLinks = academicsAdminNavLinks;
