import { academicsPath } from "@/lib/modules/paths";
import type { NavLink } from "@/lib/navigation/types";

/** Faculty Coordinator — role-scoped routes; icons match Academic Admin glyphs. */
export const coordinatorNavLinks: NavLink[] = [
  { href: academicsPath("/academics/coordinator"), label: "Dashboard", key: "dashboard", icon: "⌂" },
  {
    href: academicsPath("/academics/coordinator/enrolments"),
    label: "Students",
    key: "enrolments",
    icon: "◎",
  },
  {
    href: academicsPath("/academics/coordinator/mappings"),
    label: "Academic Mapping",
    key: "mappings",
    icon: "⇄",
  },
  {
    href: academicsPath("/academics/coordinator/timetable"),
    label: "Timetable",
    key: "timetable",
    icon: "▦",
  },
  {
    href: academicsPath("/academics/coordinator/attendance"),
    label: "Attendance",
    key: "attendance",
    icon: "✓",
  },
  {
    href: academicsPath("/academics/coordinator/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "✎",
  },
  {
    href: academicsPath("/academics/coordinator/marks"),
    label: "Marks",
    key: "marks",
    icon: "＃",
  },
  {
    href: academicsPath("/academics/coordinator/documents"),
    label: "Documents",
    key: "documents",
    icon: "☰",
  },
  {
    href: academicsPath("/academics/coordinator/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "※",
  },
  {
    href: academicsPath("/academics/coordinator/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "✉",
  },
];

export const facultyNavLinks: NavLink[] = [
  { href: academicsPath("/academics/faculty"), label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: academicsPath("/academics/faculty/classes"), label: "My Classes", key: "classes", icon: "◫" },
  {
    href: academicsPath("/academics/faculty/timetable"),
    label: "My Timetable",
    key: "timetable",
    icon: "▦",
  },
  {
    href: academicsPath("/academics/faculty/attendance"),
    label: "My Attendance",
    key: "attendance",
    icon: "✓",
  },
  {
    href: academicsPath("/academics/faculty/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "✎",
  },
  {
    href: academicsPath("/academics/faculty/marks"),
    label: "Marks",
    key: "marks",
    icon: "＃",
  },
  {
    href: academicsPath("/academics/faculty/documents"),
    label: "Documents",
    key: "documents",
    icon: "☰",
  },
  {
    href: academicsPath("/academics/faculty/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "※",
  },
  { href: academicsPath("/academics/faculty/profile"), label: "My Profile", key: "profile", icon: "◉" },
  {
    href: academicsPath("/academics/faculty/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "✉",
  },
];

export const studentNavLinks: NavLink[] = [
  { href: academicsPath("/academics/student"), label: "Home", key: "dashboard", icon: "⌂" },
  {
    href: academicsPath("/academics/student/timetable"),
    label: "My Timetable",
    key: "timetable",
    icon: "▦",
  },
  {
    href: academicsPath("/academics/student/attendance"),
    label: "My Attendance",
    key: "attendance",
    icon: "✓",
  },
  {
    href: academicsPath("/academics/student/assessments"),
    label: "Assessments",
    key: "assessments",
    icon: "✎",
  },
  {
    href: academicsPath("/academics/student/results"),
    label: "Results",
    key: "results",
    icon: "▣",
  },
  {
    href: academicsPath("/academics/student/documents"),
    label: "Documents",
    key: "documents",
    icon: "☰",
  },
  {
    href: academicsPath("/academics/student/announcements"),
    label: "Announcements",
    key: "announcements",
    icon: "※",
  },
  { href: academicsPath("/academics/student/profile"), label: "My Profile", key: "profile", icon: "◉" },
  {
    href: academicsPath("/academics/student/notifications"),
    label: "Notifications",
    key: "notifications",
    icon: "✉",
  },
];
