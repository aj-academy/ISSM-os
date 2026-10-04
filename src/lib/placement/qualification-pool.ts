import {
  matchesQualificationFilter,
  qualificationFilterIsActive,
  type ConsolidatedStudent,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";

export function qualificationCriteria(filter: QualificationFilter): QualificationFilter {
  return { ...filter, name: "" };
}

export function selectQualificationCandidates(students: ConsolidatedStudent[], filter: QualificationFilter) {
  const criteria = qualificationCriteria(filter);
  return students.filter((student) => matchesQualificationFilter(student, criteria));
}

export function qualificationCriteriaSummary(filter: QualificationFilter) {
  const criteria = qualificationCriteria(filter);
  if (!qualificationFilterIsActive(criteria)) return "";
  const parts: string[] = [];
  if (criteria.campusNotSet) parts.push("Not Set");
  else if (criteria.campuses[0]) parts.push(criteria.campuses[0]);
  if (criteria.years[0]) parts.push(criteria.years[0]);
  if (criteria.specializations[0]) parts.push(criteria.specializations[0]);
  if (criteria.sections[0]) parts.push(criteria.sections[0]);
  if (criteria.tenthPercentage != null) parts.push(`10th ≥ ${criteria.tenthPercentage}%`);
  if (criteria.twelfthPercentage != null) parts.push(`12th ≥ ${criteria.twelfthPercentage}%`);
  if (criteria.ugDegree.trim()) parts.push(criteria.ugDegree.trim());
  if (criteria.ugCollege.trim()) parts.push(criteria.ugCollege.trim());
  if (criteria.ugCgpa != null) parts.push(`UG CGPA ≥ ${criteria.ugCgpa}`);
  if (criteria.ugPercentage != null) parts.push(`UG ≥ ${criteria.ugPercentage}%`);
  if (criteria.mbaSemester1 != null) parts.push(`Semester 1 ≥ ${criteria.mbaSemester1}%`);
  if (criteria.mbaSemester2 != null) parts.push(`Semester 2 ≥ ${criteria.mbaSemester2}%`);
  if (criteria.mbaSemester3 != null) parts.push(`Semester 3 ≥ ${criteria.mbaSemester3}%`);
  if (criteria.mbaSemester4 != null) parts.push(`Semester 4 ≥ ${criteria.mbaSemester4}%`);
  return parts.join(" · ");
}

export function mergeCandidateStudents<T extends { studentId: string }>(primary: T[], extra: T[]) {
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const row of [...primary, ...extra]) {
    if (seen.has(row.studentId)) continue;
    seen.add(row.studentId);
    rows.push(row);
  }
  return rows;
}
