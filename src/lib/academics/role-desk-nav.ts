import type { AcademicsDeskSubnavItem } from "@/components/academics/desk/academics-desk-subnav";
import { academicsPath } from "@/lib/modules/paths";

/** Horizontal desk actions for Coordinator assessment surfaces. */
export function coordinatorAssessmentsSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/assessments/new"),
      label: "Create Assessment",
    },
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/assessments"),
      label: "List Assessments",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/assessments/reports"),
      label: "Reports",
    },
  ];
}

export function coordinatorMarksSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/marks"),
      label: "List Marks",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/marks/reports"),
      label: "Reports",
    },
  ];
}

export function facultyAssessmentsSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/faculty/assessments/new"),
      label: "Create Assessment",
    },
    {
      kind: "link",
      href: academicsPath("/academics/faculty/assessments"),
      label: "List Assessments",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/faculty/assessments/reports"),
      label: "Reports",
    },
  ];
}

export function facultyMarksSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/faculty/marks"),
      label: "List Marks",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/faculty/marks/reports"),
      label: "Reports",
    },
  ];
}

export function studentAssessmentsSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/student/assessments"),
      label: "List Assessments",
      exact: true,
    },
  ];
}

export function studentResultsSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/student/results"),
      label: "Results",
      exact: true,
    },
  ];
}

export function adminAssessmentsSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/admin/assessments/new"),
      label: "Create Assessment",
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/assessments"),
      label: "List Assessments",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/assessments/reports"),
      label: "Reports",
    },
  ];
}

export function adminMarksSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/admin/marks"),
      label: "List Marks",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/marks/reports"),
      label: "Reports",
    },
  ];
}

export function adminTimetableSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/admin/timetable"),
      label: "List Timetable",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/scheduling"),
      label: "Scheduling",
    },
  ];
}

export function coordinatorTimetableSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/timetable"),
      label: "List Timetable",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/coordinator/scheduling"),
      label: "Scheduling",
    },
  ];
}

export function adminOpsSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/admin/notifications"),
      label: "Notifications",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/delivery"),
      label: "Delivery",
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/email"),
      label: "Email",
    },
  ];
}

export function adminPlacementSubnav(): AcademicsDeskSubnavItem[] {
  return [
    {
      kind: "link",
      href: academicsPath("/academics/admin/placement-data"),
      label: "Placement Data",
      exact: true,
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/placement/companies"),
      label: "Companies",
    },
    {
      kind: "link",
      href: academicsPath("/academics/admin/placement/drives"),
      label: "Drives",
    },
  ];
}
