import { academicsPath } from "@/lib/modules/paths";

export const coordinatorNavLinks = [
  { href: academicsPath("/academics/coordinator"), label: "Dashboard", key: "dashboard" },
  { href: academicsPath("/academics/coordinator/enrolments"), label: "Students", key: "students" },
  { href: academicsPath("/academics/coordinator/mappings"), label: "Faculty Mappings", key: "mappings" },
  { href: academicsPath("/academics/coordinator/enrolments"), label: "Enrolments", key: "enrolments" },
  { href: academicsPath("/academics/coordinator/timetable"), label: "Timetable", key: "timetable" },
  { href: academicsPath("/academics/coordinator/notifications"), label: "Notifications", key: "notifications" },
];

export const facultyNavLinks = [
  { href: academicsPath("/academics/faculty"), label: "My Dashboard", key: "dashboard" },
  { href: academicsPath("/academics/faculty/classes"), label: "My Classes", key: "classes" },
  { href: academicsPath("/academics/faculty/timetable"), label: "My Timetable", key: "timetable" },
  { href: academicsPath("/academics/faculty/profile"), label: "My Profile", key: "profile" },
  { href: academicsPath("/academics/faculty/notifications"), label: "Notifications", key: "notifications" },
];

export const studentNavLinks = [
  { href: academicsPath("/academics/student"), label: "Home", key: "dashboard" },
  { href: academicsPath("/academics/student/timetable"), label: "Timetable", key: "timetable" },
  { href: academicsPath("/academics/student/profile"), label: "Profile", key: "profile" },
  { href: academicsPath("/academics/student/notifications"), label: "Notifications", key: "notifications" },
];
