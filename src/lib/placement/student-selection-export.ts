import { escapeCsvCell } from "@/lib/imports/csv";
import {
  placementCampusLabel,
  placementContactDisplay,
  placementHouseLabel,
  placementMentorLabel,
  type ConsolidatedStudent,
} from "@/lib/placement/student-dataset";

/** Placement qualifications have no archive column, and this screen must not delete student_profiles. */
export const PLACEMENT_STUDENT_DELETE_UNSUPPORTED =
  "Delete Selected is unavailable. Academic student records are not deleted from Placement, and there is no placement-only archive for these rows yet.";

const EXPORT_HEADERS = [
  "Name",
  "Campus",
  "Year",
  "Specialization",
  "Section",
  "House",
  "Mentor",
  "Mobile Number",
  "Email Address",
  "UG Percentage",
] as const;

function cell(value: string | number | null | undefined) {
  return escapeCsvCell(value == null ? "" : String(value));
}

/** CSV of the checked students only, in the given order. Formula-leading cells are prefixed. */
export function placementStudentSelectionCsv(students: readonly ConsolidatedStudent[]) {
  const lines = students.map((student) =>
    [
      cell(student.name),
      cell(placementCampusLabel(student.campus)),
      cell(student.year),
      cell(student.specialization),
      cell(student.section),
      cell(placementHouseLabel(student.house)),
      cell(placementMentorLabel(student.mentorName)),
      cell(placementContactDisplay(student.mobile)),
      cell(placementContactDisplay(student.officialEmail)),
      cell(student.ugPercentage),
    ].join(","),
  );
  return [EXPORT_HEADERS.map((header) => escapeCsvCell(header)).join(","), ...lines].join("\r\n");
}

export function placementStudentsForExport(
  students: readonly ConsolidatedStudent[],
  selectedIds: readonly string[],
) {
  const selected = new Set(selectedIds);
  return students.filter((student) => selected.has(student.studentId));
}
