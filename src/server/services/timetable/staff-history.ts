import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  buildStaffClassHistorySummary,
  createStaffClassHistoryRow,
  type AttendanceEvidenceSnapshot,
  type StaffTimetableHistoryResult,
  type StaffTimetableOption,
} from "@/lib/timetable/staff-history";
import { DEFAULT_INSTITUTION_TIMEZONE, todayCivilDate } from "@/lib/timetable/day-of-week";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveManagerWeek } from "@/server/services/timetable/resolve";
import { institutionCivilToday } from "@/server/services/timetable/timezone";
import type { EffectiveOccurrence } from "@/types/timetable";

type ScopedAssignment = {
  id: string;
  facultyProfileId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  academicYearId: string | null;
  facultyName: string;
};

export async function loadStaffTimetableHistory(input: {
  staffId: string;
  weekStart: string;
  selectedDate?: string | null;
  programmeId?: string;
  academicYearId?: string;
  sectionId?: string;
  staffOptions: StaffTimetableOption[];
  allAssignments: ScopedAssignment[];
  academicYears: Array<{ id: string; label: string }>;
}): Promise<{
  occurrences: EffectiveOccurrence[];
  history: StaffTimetableHistoryResult | null;
  truncated: boolean;
}> {
  const session = await requireTimetableManager();
  const staffOption = input.staffOptions.find((row) => row.id === input.staffId);
  if (!staffOption) {
    // Reject unauthorized or out-of-scope staff selection cleanly.
    return {
      occurrences: [],
      history: null,
      truncated: false,
    };
  }

  const matchingAssignments = input.allAssignments.filter((row) => {
    if (row.facultyProfileId !== input.staffId) return false;
    if (input.programmeId && row.programmeId !== input.programmeId) return false;
    if (input.academicYearId && row.academicYearId !== input.academicYearId) return false;
    if (input.sectionId && row.sectionId !== input.sectionId) return false;
    return true;
  });

  if (matchingAssignments.length === 0) {
    return {
      occurrences: [],
      history: buildStaffClassHistorySummary({
        staffId: staffOption.id,
        staffName: staffOption.label,
        rows: [],
      }),
      truncated: false,
    };
  }

  const assignmentIds = matchingAssignments.map((row) => row.id);
  const { occurrences: weekOccurrences, truncated } = await resolveManagerWeek(
    input.weekStart,
    { facultyAssignmentIds: assignmentIds },
  );

  const filteredOccurrences = input.selectedDate
    ? weekOccurrences.filter((occ) => occ.date === input.selectedDate)
    : weekOccurrences;

  const dates = [...new Set(filteredOccurrences.map((occ) => occ.date))];
  const supabase = await createAuthenticatedServerClient();

  const attendanceByEntryDate = new Map<string, AttendanceEvidenceSnapshot>();
  const attendanceByAssignDate = new Map<string, AttendanceEvidenceSnapshot>();

  if (dates.length > 0) {
    const { data: attendanceRows, error: attendanceError } = await supabase
      .from("academic_attendance_sessions")
      .select(
        "id, timetable_entry_id, faculty_assignment_id, attendance_date, status, conduct_status, submitted_by, created_by",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("mode", "PERIOD_WISE")
      .in("faculty_assignment_id", assignmentIds)
      .in("attendance_date", dates)
      .limit(200);
    if (attendanceError) {
      throw new AppError("INTERNAL_ERROR", "Unable to load class completion records.");
    }

    const conductorIds = [
      ...new Set(
        (attendanceRows ?? [])
          .map((row) => (row.submitted_by as string | null) ?? (row.created_by as string | null))
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const conductorNames = new Map<string, string>();
    if (conductorIds.length > 0) {
      const { data: users } = await supabase
        .from("users")
        .select("id, full_name, email")
        .in("id", conductorIds);
      for (const user of users ?? []) {
        conductorNames.set(
          user.id,
          String(user.full_name || user.email || "Staff"),
        );
      }
    }

    for (const row of attendanceRows ?? []) {
      const conductorId =
        (row.submitted_by as string | null) ?? (row.created_by as string | null);
      const snapshot: AttendanceEvidenceSnapshot = {
        status: row.status as AttendanceEvidenceSnapshot["status"],
        conductStatus: row.conduct_status as AttendanceEvidenceSnapshot["conductStatus"],
        conductingStaffName: conductorId ? (conductorNames.get(conductorId) ?? null) : null,
      };
      if (row.timetable_entry_id) {
        attendanceByEntryDate.set(
          `${row.timetable_entry_id}:${row.attendance_date}`,
          snapshot,
        );
      }
      if (row.faculty_assignment_id) {
        attendanceByAssignDate.set(
          `${row.faculty_assignment_id}:${row.attendance_date}`,
          snapshot,
        );
      }
    }
  }

  const todayCivil =
    (await institutionCivilToday(session.user.institution_id)) ??
    todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE);

  const assignmentById = new Map(matchingAssignments.map((row) => [row.id, row]));
  const yearLabelById = new Map(input.academicYears.map((row) => [row.id, row.label]));

  const rows = [...filteredOccurrences]
    .sort((a, b) =>
      a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date),
    )
    .map((occ) => {
      const assignment = assignmentById.get(occ.assignmentId);
      const academicYearName =
        (assignment?.academicYearId
          ? yearLabelById.get(assignment.academicYearId)
          : undefined) ?? "—";
      const evidence =
        attendanceByEntryDate.get(`${occ.entryId}:${occ.date}`) ??
        attendanceByAssignDate.get(`${occ.assignmentId}:${occ.date}`) ??
        null;
      return createStaffClassHistoryRow({
        entryId: occ.entryId,
        assignmentId: occ.assignmentId,
        date: occ.date,
        startTime: occ.startTime,
        endTime: occ.endTime,
        programmeName: occ.programmeName,
        academicYearName,
        semesterName: occ.semesterName,
        sectionName: occ.sectionName,
        subjectName: occ.subjectName,
        assignedStaffName: occ.facultyName || staffOption.label,
        occurrenceStatus: occ.status,
        todayCivilDate: todayCivil,
        attendance: evidence,
      });
    });

  return {
    occurrences: weekOccurrences,
    history: buildStaffClassHistorySummary({
      staffId: staffOption.id,
      staffName: staffOption.label,
      rows,
    }),
    truncated,
  };
}
