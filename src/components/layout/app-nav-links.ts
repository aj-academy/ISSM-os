import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

/** Faculty Coordinator — role-scoped routes; Lucide icons match Admin feature map. */
export const coordinatorNavLinks: NavLink[] = [
  { href: academicsPath("/academics/coordinator"), label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  {
    href: academicsPath("/academics/coordinator/enrolments"),
    label: "Students",
    key: "enrolments",
    icon: "GraduationCap",
  },
  {
    href: academicsPath("/academics/coordinator/mappings"),
    label: "Academic Mapping",
    key: "mappings",
    icon: "Network",
  },
  {
    href: academicsPath("/academics/coordinator/timetable"),
    label: "Timetable",
    key: "timetable",
    icon: "CalendarDays",
  },
  {
    href: academicsPath("/academics/coordinator/attendance"),
    label: "Attendance",
    key: "attendance",
    icon: "ClipboardCheck",
  },
  {
    href: academicsPath("/academics/coordinator/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "FileCheck2",
  },
  {
    href: academicsPath("/academics/coordinator/marks"),
    label: "Marks",
    key: "marks",
    icon: "ChartNoAxesColumnIncreasing",
  },
  {
    href: academicsPath("/academics/coordinator/documents"),
    label: "Documents",
    key: "documents",
    icon: "FolderOpen",
  },
  {
    href: academicsPath("/academics/coordinator/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "Megaphone",
  },
  {
    href: academicsPath("/academics/coordinator/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "Bell",
  },
];

export const facultyNavLinks: NavLink[] = [
  { href: academicsPath("/academics/faculty"), label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: academicsPath("/academics/faculty/classes"), label: "My Classes", key: "classes", icon: "BookOpen" },
  {
    href: academicsPath("/academics/faculty/timetable"),
    label: "My Timetable",
    key: "timetable",
    icon: "CalendarDays",
  },
  {
    href: academicsPath("/academics/faculty/attendance"),
    label: "My Attendance",
    key: "attendance",
    icon: "ClipboardCheck",
  },
  {
    href: academicsPath("/academics/faculty/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "FileCheck2",
  },
  {
    href: academicsPath("/academics/faculty/marks"),
    label: "Marks",
    key: "marks",
    icon: "ChartNoAxesColumnIncreasing",
  },
  {
    href: academicsPath("/academics/faculty/documents"),
    label: "Documents",
    key: "documents",
    icon: "FolderOpen",
  },
  {
    href: academicsPath("/academics/faculty/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "Megaphone",
  },
  { href: academicsPath("/academics/faculty/profile"), label: "My Profile", key: "profile", icon: "CircleUser" },
  {
    href: academicsPath("/academics/faculty/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "Bell",
  },
];

export const studentNavLinks: NavLink[] = [
  { href: academicsPath("/academics/student"), label: "Home", key: "dashboard", icon: "LayoutDashboard" },
  {
    href: academicsPath("/academics/student/timetable"),
    label: "My Timetable",
    key: "timetable",
    icon: "CalendarDays",
  },
  {
    href: academicsPath("/academics/student/attendance"),
    label: "My Attendance",
    key: "attendance",
    icon: "ClipboardCheck",
  },
  {
    href: academicsPath("/academics/student/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "FileCheck2",
  },
  {
    href: academicsPath("/academics/student/results"),
    label: "Results",
    key: "results",
    icon: "ChartNoAxesColumnIncreasing",
  },
  {
    href: academicsPath("/academics/student/documents"),
    label: "Documents",
    key: "documents",
    icon: "FolderOpen",
  },
  {
    href: academicsPath("/academics/student/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "Megaphone",
  },
  { href: academicsPath("/academics/student/profile"), label: "My Profile", key: "profile", icon: "CircleUser" },
  {
    href: academicsPath("/academics/student/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "Bell",
  },
];
