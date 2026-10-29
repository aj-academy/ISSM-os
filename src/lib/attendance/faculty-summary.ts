export type FacultySummarySessionRow = {
  id: string;
  status: string;
  conduct_status: string | null;
  faculty_assignment_id?: string | null;
  class_teacher_assignment_id?: string | null;
  subject_id: string | null;
  section_id: string;
  mode?: string | null;
  subjects?: { name?: string } | Array<{ name?: string }> | null;
  sections?: { name?: string } | Array<{ name?: string }> | null;
};

export type FacultySummaryTotals = {
  sessionsConducted: number;
  sessionsSubmitted: number;
  sessionsDraft: number;
  bySubject: Array<{
    subjectName: string;
    sectionLabel: string;
    conducted: number;
    submitted: number;
  }>;
};

function relationName(
  value: FacultySummarySessionRow["subjects"] | FacultySummarySessionRow["sections"],
): string {
  const row = Array.isArray(value) ? value[0] : value;
  return String(row?.name ?? "");
}

/**
 * Fold own faculty attendance sessions for the landing counters.
 * Includes PERIOD_WISE subject sessions and TWICE_DAILY class-teacher sessions.
 */
export function foldFacultyAttendanceSummaryRows(
  rows: FacultySummarySessionRow[],
): FacultySummaryTotals {
  let sessionsConducted = 0;
  let sessionsSubmitted = 0;
  let sessionsDraft = 0;
  const byKey = new Map<
    string,
    { subjectName: string; sectionLabel: string; conducted: number; submitted: number }
  >();

  for (const row of rows) {
    const isClassTeacher = Boolean(row.class_teacher_assignment_id) && row.mode === "TWICE_DAILY";
    const subjectName = isClassTeacher ? "Class Teacher" : relationName(row.subjects) || "Subject";
    const sectionLabel = relationName(row.sections) || "Section";
    const key = isClassTeacher
      ? `class-teacher:${row.section_id}`
      : `${row.subject_id ?? "x"}:${row.section_id}`;
    const current = byKey.get(key) ?? {
      subjectName,
      sectionLabel,
      conducted: 0,
      submitted: 0,
    };
    if (row.conduct_status === "CONDUCTED") {
      sessionsConducted += 1;
      current.conducted += 1;
      if (row.status === "DRAFT") sessionsDraft += 1;
      if (row.status === "SUBMITTED" || row.status === "LOCKED") {
        sessionsSubmitted += 1;
        current.submitted += 1;
      }
    }
    byKey.set(key, current);
  }

  return {
    sessionsConducted,
    sessionsSubmitted,
    sessionsDraft,
    bySubject: [...byKey.values()].sort(
      (a, b) =>
        a.subjectName.localeCompare(b.subjectName) || a.sectionLabel.localeCompare(b.sectionLabel),
    ),
  };
}
