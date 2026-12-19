/** Academics Attendance — domain types (DB-shaped snake_case). */

export const ATTENDANCE_MODES = ["TWICE_DAILY", "PERIOD_WISE"] as const;
export type AttendanceMode = (typeof ATTENDANCE_MODES)[number];

export const ATTENDANCE_DAILY_SLOTS = ["MORNING", "AFTERNOON"] as const;
export type AttendanceDailySlot = (typeof ATTENDANCE_DAILY_SLOTS)[number];

/** Lifecycle status — orthogonal to conduct_status. */
export const ATTENDANCE_SESSION_STATUSES = ["DRAFT", "SUBMITTED", "LOCKED"] as const;
export type AttendanceSessionStatus = (typeof ATTENDANCE_SESSION_STATUSES)[number];

/** Session conduct — whether the class/session actually occurred. */
export const ATTENDANCE_CONDUCT_STATUSES = [
  "CONDUCTED",
  "NO_CLASS",
  "FACULTY_LEAVE",
  "COLLEGE_LEAVE",
  "CANCELLED",
] as const;
export type AttendanceConductStatus = (typeof ATTENDANCE_CONDUCT_STATUSES)[number];

export const ATTENDANCE_CONDUCT_LABELS: Record<AttendanceConductStatus, string> = {
  CONDUCTED: "Conducted",
  NO_CLASS: "No Class",
  FACULTY_LEAVE: "Faculty Leave",
  COLLEGE_LEAVE: "College Leave",
  CANCELLED: "Cancelled",
};

/** Faculty may mark these before submit on period-wise sessions only. */
export const FACULTY_NOT_CONDUCTED_REASONS = ["NO_CLASS", "FACULTY_LEAVE"] as const;
export type FacultyNotConductedReason = (typeof FACULTY_NOT_CONDUCTED_REASONS)[number];

/** Final student-level statuses (no LEAVE). */
export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "OD"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
  OD: "OD",
};

/** Concise helper copy for OD chooser / tooltips. */
export const ATTENDANCE_OD_HELPER = "Official Duty / Approved Leave";
export const ATTENDANCE_ABSENT_HELPER = "Student absent / personal leave";

export const ATTENDANCE_CORRECTION_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type AttendanceCorrectionStatus = (typeof ATTENDANCE_CORRECTION_STATUSES)[number];

export type AcademicAttendanceSession = {
  id: string;
  institution_id: string;
  attendance_date: string;
  mode: AttendanceMode;
  daily_slot: AttendanceDailySlot | null;
  timetable_entry_id: string | null;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  faculty_assignment_id: string | null;
  class_teacher_assignment_id?: string | null;
  subject_id: string | null;
  status: AttendanceSessionStatus;
  conduct_status: AttendanceConductStatus;
  conduct_reason: string | null;
  conduct_marked_by: string | null;
  conduct_marked_at: string | null;
  created_by: string;
  submitted_by: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  scope_id?: string | null;
};

export type AcademicAttendanceEntry = {
  id: string;
  institution_id: string;
  attendance_session_id: string;
  student_profile_id: string;
  student_enrolment_id: string;
  status: AttendanceStatus;
  marked_by: string;
  marked_at: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type AcademicAttendanceCorrectionRequest = {
  id: string;
  institution_id: string;
  attendance_entry_id: string;
  original_status: AttendanceStatus;
  requested_status: AttendanceStatus;
  reason: string;
  requested_by: string;
  requested_at: string;
  status: AttendanceCorrectionStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_comment: string | null;
  created_at: string;
  updated_at: string;
};

export type AcademicAttendanceCollegeLeave = {
  id: string;
  institution_id: string;
  attendance_date: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  reason: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type CreateTwiceDailySessionInput = {
  attendanceDate: string;
  dailySlot: AttendanceDailySlot;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  facultyAssignmentId?: string | null;
  subjectId?: string | null;
};

export type CreatePeriodWiseSessionInput = {
  attendanceDate: string;
  timetableEntryId: string;
  facultyAssignmentId: string;
};

export type MarkAttendanceEntryInput = {
  sessionId: string;
  studentProfileId: string;
  studentEnrolmentId: string;
  status: AttendanceStatus;
};

export type RequestAttendanceCorrectionInput = {
  entryId: string;
  requestedStatus: AttendanceStatus;
  reason: string;
};

export type AttendanceRosterStudent = {
  enrolmentId: string;
  studentProfileId: string;
  registerNumber: string;
  fullName: string;
  status: AttendanceStatus | null;
  entryId: string | null;
};

export type FacultyAttendanceSectionOption = {
  facultyAssignmentId: string | null;
  classTeacherAssignmentId: string | null;
  accessSource: "SUBJECT_FACULTY" | "CLASS_TEACHER";
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string | null;
  label: string;
  subjectName: string;
};

export type FacultyPeriodClassOption = {
  timetableEntryId: string;
  facultyAssignmentId: string;
  attendanceDate: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  sectionName: string;
  programmeName: string;
  batchName: string;
  semesterName: string;
  room: string | null;
  sessionId: string | null;
  sessionStatus: AttendanceSessionStatus | null;
  conductStatus: AttendanceConductStatus | null;
  collegeLeave: boolean;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string | null;
  /** Derived: scheduled period end has passed (institution timezone). */
  periodEnded: boolean;
  /** Derived: attendance session already submitted/locked. */
  attendanceRecorded: boolean;
  /** Human reason when Class Finished is unavailable. */
  finishBlockedReason: string | null;
};

export type FacultyTwiceDailySessionSummary = {
  facultyAssignmentId: string | null;
  classTeacherAssignmentId: string | null;
  accessSource: "SUBJECT_FACULTY" | "CLASS_TEACHER";
  label: string;
  subjectName: string;
  sessionId: string | null;
  sessionStatus: AttendanceSessionStatus | null;
  conductStatus: AttendanceConductStatus | null;
  collegeLeave: boolean;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
};

export type AttendanceCorrectionListItem = {
  id: string;
  attendanceEntryId: string;
  originalStatus: AttendanceStatus;
  requestedStatus: AttendanceStatus;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  status: AttendanceCorrectionStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  attendanceSessionId: string;
  attendanceDate: string;
  sessionMode: string;
  dailySlot: string | null;
  programmeName: string;
  sectionName: string;
};

export type AttendancePercentageSummary = {
  presentCount: number;
  absentCount: number;
  odCount: number;
  attendedCount: number;
  countedSessions: number;
  percentage: number | null;
  thresholdPercent: number;
  meetsThreshold: boolean | null;
  displayPercentage: string | null;
  statusLabel: string;
};

export type StudentSubjectAttendanceRow = {
  subjectId: string;
  subjectName: string;
  conductedPeriods: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  percentage: number | null;
  displayPercentage: string | null;
  meetsThreshold: boolean | null;
};

export type StudentAttendanceHistoryRow = {
  attendanceDate: string;
  mode: AttendanceMode;
  dailySlot: AttendanceDailySlot | null;
  periodLabel: string;
  subjectName: string;
  conductStatus: AttendanceConductStatus;
  studentStatus: AttendanceStatus | null;
};

export type OversightSessionRow = {
  sessionId: string | null;
  attendanceDate: string;
  mode: AttendanceMode;
  dailySlot: AttendanceDailySlot | null;
  programmeName: string;
  sectionName: string;
  subjectName: string | null;
  lifecycleStatus: AttendanceSessionStatus | null;
  conductStatus: AttendanceConductStatus | null;
  displayStatus: string;
  collegeLeave: boolean;
  presentCount: number;
  absentCount: number;
  odCount: number;
};
