import { formatDisplayDate } from "@/lib/datetime/display-format";
import { isoWeekdayFromCivilDate } from "@/lib/timetable/day-of-week";
import { timeToMinutes } from "@/lib/timetable/periods";
import { ISO_WEEKDAY_LABELS } from "@/types/timetable";

export type StaffTimetableOption = {
  id: string;
  label: string;
  programmeIds: string[];
  academicYearIds: string[];
  sectionIds: string[];
};

export type StaffClassStatus =
  | "CONDUCTED"
  | "PENDING"
  | "PENDING_UNVERIFIED"
  | "CANCELLED";

export type StaffClassHistoryRow = {
  entryId: string;
  assignmentId: string;
  date: string;
  displayDate: string;
  dayLabel: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  programmeName: string;
  academicYearName: string;
  semesterName: string;
  sectionName: string;
  subjectName: string;
  assignedStaffName: string;
  actualConductingStaffName: string | null;
  classStatus: StaffClassStatus;
  classStatusLabel: string;
};

export type StaffWorkloadSummary = {
  staffId: string;
  staffName: string;
  totalScheduled: number;
  classesConducted: number;
  pendingClasses: number;
  cancelledClasses: number;
  totalTeachingMinutes: number;
  totalTeachingHoursLabel: string;
  conductedTeachingMinutes: number;
  conductedTeachingHoursLabel: string;
};

export type StaffTimetableHistoryResult = {
  summary: StaffWorkloadSummary;
  rows: StaffClassHistoryRow[];
};

export type AttendanceEvidenceSnapshot = {
  status: "DRAFT" | "SUBMITTED" | "LOCKED";
  conductStatus:
    | "CONDUCTED"
    | "NO_CLASS"
    | "FACULTY_LEAVE"
    | "COLLEGE_LEAVE"
    | "CANCELLED";
  conductingStaffName: string | null;
};

const NON_CONDUCTED_LABELS: Record<
  Exclude<AttendanceEvidenceSnapshot["conductStatus"], "CONDUCTED">,
  string
> = {
  CANCELLED: "Cancelled",
  NO_CLASS: "No Class",
  FACULTY_LEAVE: "Faculty Leave",
  COLLEGE_LEAVE: "College Leave",
};

/**
 * Classifies a timetable occurrence strictly from verified attendance evidence.
 * Never marks a past scheduled class as conducted merely because its time passed.
 */
export function classifyStaffClassStatus(input: {
  occurrenceStatus: "SCHEDULED" | "CANCELLED" | "RESCHEDULED";
  date: string;
  todayCivilDate: string;
  attendance: AttendanceEvidenceSnapshot | null;
}): {
  classStatus: StaffClassStatus;
  classStatusLabel: string;
  actualConductingStaffName: string | null;
} {
  if (input.occurrenceStatus === "CANCELLED") {
    return {
      classStatus: "CANCELLED",
      classStatusLabel: "Cancelled",
      actualConductingStaffName: null,
    };
  }

  const att = input.attendance;
  if (att) {
    if (att.conductStatus !== "CONDUCTED") {
      return {
        classStatus: "CANCELLED",
        classStatusLabel: NON_CONDUCTED_LABELS[att.conductStatus] ?? "Cancelled",
        actualConductingStaffName: null,
      };
    }
    if (att.status === "SUBMITTED" || att.status === "LOCKED") {
      return {
        classStatus: "CONDUCTED",
        classStatusLabel: "Conducted",
        actualConductingStaffName: att.conductingStaffName,
      };
    }
  }

  if (input.date < input.todayCivilDate) {
    return {
      classStatus: "PENDING_UNVERIFIED",
      classStatusLabel: "Pending (Unverified)",
      actualConductingStaffName: null,
    };
  }

  return {
    classStatus: "PENDING",
    classStatusLabel: "Pending",
    actualConductingStaffName: null,
  };
}

export function formatTeachingHours(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = safe / 60;
  return `${Number.isInteger(hours) ? hours.toFixed(0) : hours.toFixed(1)} hrs`;
}

export function buildStaffClassHistorySummary(input: {
  staffId: string;
  staffName: string;
  rows: StaffClassHistoryRow[];
}): StaffTimetableHistoryResult {
  let classesConducted = 0;
  let pendingClasses = 0;
  let cancelledClasses = 0;
  let totalTeachingMinutes = 0;
  let conductedTeachingMinutes = 0;

  for (const row of input.rows) {
    if (row.classStatus === "CANCELLED") {
      cancelledClasses += 1;
      continue;
    }
    totalTeachingMinutes += row.durationMinutes;
    if (row.classStatus === "CONDUCTED") {
      classesConducted += 1;
      conductedTeachingMinutes += row.durationMinutes;
    } else {
      pendingClasses += 1;
    }
  }

  return {
    summary: {
      staffId: input.staffId,
      staffName: input.staffName,
      totalScheduled: input.rows.length - cancelledClasses,
      classesConducted,
      pendingClasses,
      cancelledClasses,
      totalTeachingMinutes,
      totalTeachingHoursLabel: formatTeachingHours(totalTeachingMinutes),
      conductedTeachingMinutes,
      conductedTeachingHoursLabel: formatTeachingHours(conductedTeachingMinutes),
    },
    rows: input.rows,
  };
}

export function createStaffClassHistoryRow(input: {
  entryId: string;
  assignmentId: string;
  date: string;
  startTime: string;
  endTime: string;
  programmeName: string;
  academicYearName: string;
  semesterName: string;
  sectionName: string;
  subjectName: string;
  assignedStaffName: string;
  occurrenceStatus: "SCHEDULED" | "CANCELLED" | "RESCHEDULED";
  todayCivilDate: string;
  attendance: AttendanceEvidenceSnapshot | null;
}): StaffClassHistoryRow {
  const weekday = isoWeekdayFromCivilDate(input.date);
  const startMin = timeToMinutes(input.startTime);
  const endMin = timeToMinutes(input.endTime);
  const durationMinutes = Math.max(0, endMin - startMin);
  const classified = classifyStaffClassStatus({
    occurrenceStatus: input.occurrenceStatus,
    date: input.date,
    todayCivilDate: input.todayCivilDate,
    attendance: input.attendance,
  });

  return {
    entryId: input.entryId,
    assignmentId: input.assignmentId,
    date: input.date,
    displayDate: formatDisplayDate(input.date),
    dayLabel: ISO_WEEKDAY_LABELS[weekday],
    startTime: input.startTime,
    endTime: input.endTime,
    durationMinutes,
    programmeName: input.programmeName,
    academicYearName: input.academicYearName,
    semesterName: input.semesterName,
    sectionName: input.sectionName,
    subjectName: input.subjectName,
    assignedStaffName: input.assignedStaffName,
    actualConductingStaffName: classified.actualConductingStaffName,
    classStatus: classified.classStatus,
    classStatusLabel: classified.classStatusLabel,
  };
}
