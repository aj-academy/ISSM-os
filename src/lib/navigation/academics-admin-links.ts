import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

export const academicsAdminNavLinks: NavLink[] = [
  {
    href: academicsPath("/academics/admin"),
    label: "Dashboard",
    key: "dashboard",
    icon: "LayoutDashboard",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/academic"),
    label: "Setup",
    key: "academic",
    icon: "School",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin/students"),
    label: "Students",
    key: "students",
    icon: "GraduationCap",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin/faculty"),
    label: "Faculty",
    key: "faculty",
    icon: "UsersRound",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin/mappings"),
    label: "Faculty Mapping",
    key: "mappings",
    icon: "Network",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin/pending-mappings"),
    label: "Assignments",
    key: "pending",
    icon: "ListTodo",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin/timetable"),
    label: "Timetable",
    key: "timetable",
    icon: "CalendarDays",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin/attendance"),
    label: "Attendance",
    key: "attendance",
    icon: "ClipboardCheck",
    group: "Academic Operations",
  },
  {
    href: academicsPath("/academics/admin/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "FileCheck2",
    group: "Academic Operations",
  },
  {
    href: academicsPath("/academics/admin/marks"),
    label: "Marks",
    key: "marks",
    icon: "ChartNoAxesColumnIncreasing",
    group: "Academic Operations",
  },
  {
    href: academicsPath("/academics/admin/documents"),
    label: "Documents",
    key: "documents",
    icon: "FolderOpen",
    group: "Academic Operations",
  },
  {
    href: academicsPath("/academics/admin/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "Megaphone",
    group: "Academic Operations",
  },
  {
    href: academicsPath("/academics/admin/assessments/reports"),
    label: "Reports",
    key: "reports",
    icon: "ChartNoAxesCombined",
    group: "Academic Operations",
  },
  {
    href: academicsPath("/academics/admin/scopes"),
    label: "Staff Access",
    key: "scopes",
    icon: "Shield",
    group: "Access",
  },
  {
    href: academicsPath("/academics/admin/placement-data"),
    label: "Placement Data",
    key: "placement-data",
    icon: "BriefcaseBusiness",
    group: "Placement",
  },
  {
    href: academicsPath("/academics/admin/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "Bell",
    group: "System",
  },
  {
    href: academicsPath("/academics/admin/delivery"),
    label: "Delivery",
    key: "delivery",
    icon: "Send",
    group: "System",
  },
  {
    href: academicsPath("/academics/admin/email"),
    label: "Email Status",
    key: "email",
    icon: "Mail",
    group: "System",
  },
];

/** @deprecated Use academicsAdminNavLinks */
export const superAdminNavLinks = academicsAdminNavLinks;
