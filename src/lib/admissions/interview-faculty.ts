export type InterviewFacultyCandidate = {
  facultyProfileId: string;
  userId: string | null;
  fullName: string;
  department: string | null;
  designation: string | null;
  status: string;
  institutionId: string;
  userStatus: string;
};

export type InterviewFacultyChoice = {
  facultyProfileId: string;
  userId: string;
  fullName: string;
  department: string | null;
  designation: string | null;
};

/**
 * Active faculty in one institution who already have a user account.
 * Does not create users or staff memberships.
 */
export function eligibleInterviewFaculty(
  rows: InterviewFacultyCandidate[],
  institutionId: string,
): InterviewFacultyChoice[] {
  const seen = new Set<string>();
  const choices: InterviewFacultyChoice[] = [];
  for (const row of rows) {
    if (row.institutionId !== institutionId) continue;
    if (row.status !== "ACTIVE" || row.userStatus !== "ACTIVE") continue;
    if (!row.userId || seen.has(row.userId)) continue;
    const fullName = row.fullName.trim();
    if (!fullName) continue;
    seen.add(row.userId);
    choices.push({
      facultyProfileId: row.facultyProfileId,
      userId: row.userId,
      fullName,
      department: row.department?.trim() || null,
      designation: row.designation?.trim() || null,
    });
  }
  return choices.sort((left, right) => left.fullName.localeCompare(right.fullName));
}

export function filterInterviewFaculty(choices: InterviewFacultyChoice[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return choices;
  return choices.filter((choice) =>
    [choice.fullName, choice.department, choice.designation]
      .filter((value): value is string => Boolean(value))
      .some((value) => value.toLowerCase().includes(needle)),
  );
}
