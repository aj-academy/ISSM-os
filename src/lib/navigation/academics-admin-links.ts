import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

/** Sidebar groups render in first-appearance order, so keep each group's links contiguous. */
export const ACADEMICS_ADMIN_NAV_GROUP_ORDER = [
  "Academic Setup",
  "Academics",
  "Access",
  "Placement",
  "System",
] as const;

export const academicsAdminNavLinks: NavLink[] = [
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
    href: academicsPath("/academics/admin/timetable"),
    label: "Timetable",
    key: "timetable",
    icon: "CalendarDays",
    group: "Academic Setup",
  },
  {
    href: academicsPath("/academics/admin"),
    label: "Dashboard",
    key: "dashboard",
    icon: "LayoutDashboard",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/attendance"),
    label: "Attendance",
    key: "attendance",
    icon: "ClipboardCheck",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "FileCheck2",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/marks"),
    label: "Marks",
    key: "marks",
    icon: "ChartNoAxesColumnIncreasing",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/documents"),
    label: "Documents",
    key: "documents",
    icon: "FolderOpen",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/reports"),
    label: "Reports",
    key: "reports",
    icon: "ChartNoAxesCombined",
    group: "Academics",
  },
  {
    href: academicsPath("/academics/admin/scopes"),
    label: "Staff Invitations",
    key: "scopes",
    icon: "UserPlus",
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
];

/** @deprecated Use academicsAdminNavLinks */
export const superAdminNavLinks = academicsAdminNavLinks;
