const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type SessionRosterEnrolment = {
  id: string;
  studentProfileId: string;
  institutionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type AttendanceSessionRosterScope = {
  institutionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  attendanceDate: string;
};

export function enrolmentCoversAttendanceDate(input: {
  effectiveFrom: string;
  effectiveTo: string | null;
  attendanceDate: string;
}) {
  if (!CIVIL_DATE.test(input.effectiveFrom) || !CIVIL_DATE.test(input.attendanceDate)) return false;
  if (input.effectiveTo && !CIVIL_DATE.test(input.effectiveTo)) return false;
  if (input.effectiveFrom > input.attendanceDate) return false;
  if (input.effectiveTo && input.effectiveTo < input.attendanceDate) return false;
  return true;
}

function sameAcademicScope(enrolment: SessionRosterEnrolment, session: AttendanceSessionRosterScope) {
  return (
    enrolment.institutionId === session.institutionId &&
    enrolment.programmeId === session.programmeId &&
    enrolment.batchId === session.batchId &&
    enrolment.semesterId === session.semesterId &&
    enrolment.sectionId === session.sectionId
  );
}

/**
 * A student is on the session roster when an enrolment for that section covers
 * the session date. Progression stores the next start date on the closed row,
 * so both rows contain the boundary date; the later start owns that date.
 * Status is not used, so a later exit still covers the earlier session.
 */
export function enrolmentEligibleForAttendanceSession(input: {
  session: AttendanceSessionRosterScope;
  enrolment: SessionRosterEnrolment;
  studentEnrolments: SessionRosterEnrolment[];
}) {
  const { session, enrolment, studentEnrolments } = input;
  if (!sameAcademicScope(enrolment, session)) return false;
  if (
    !enrolmentCoversAttendanceDate({
      effectiveFrom: enrolment.effectiveFrom,
      effectiveTo: enrolment.effectiveTo,
      attendanceDate: session.attendanceDate,
    })
  ) {
    return false;
  }

  return !studentEnrolments.some(
    (other) =>
      other.id !== enrolment.id &&
      other.studentProfileId === enrolment.studentProfileId &&
      other.institutionId === enrolment.institutionId &&
      other.effectiveFrom > enrolment.effectiveFrom &&
      enrolmentCoversAttendanceDate({
        effectiveFrom: other.effectiveFrom,
        effectiveTo: other.effectiveTo,
        attendanceDate: session.attendanceDate,
      }),
  );
}
