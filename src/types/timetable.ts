export const TIMETABLE_SCHEDULE_TYPES = ["WEEKLY", "ONE_OFF"] as const;
export type TimetableScheduleType = (typeof TIMETABLE_SCHEDULE_TYPES)[number];

export const TIMETABLE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type TimetableStatus = (typeof TIMETABLE_STATUSES)[number];

export const TIMETABLE_EXCEPTION_TYPES = ["CANCELLED", "RESCHEDULED"] as const;
export type TimetableExceptionType = (typeof TIMETABLE_EXCEPTION_TYPES)[number];

/** ISO 8601 weekday: 1 = Monday … 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const ISO_WEEKDAY_LABELS: Record<IsoWeekday, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
};

export type TimetableEntry = {
  id: string;
  institution_id: string;
  faculty_assignment_id: string;
  schedule_type: TimetableScheduleType;
  day_of_week: IsoWeekday | null;
  specific_date: string | null;
  effective_from: string | null;
  effective_to: string | null;
  start_time: string;
  end_time: string;
  room: string | null;
  notes: string | null;
  status: TimetableStatus;
  version: number;
  published_at: string | null;
  published_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TimetableException = {
  id: string;
  institution_id: string;
  timetable_entry_id: string;
  exception_date: string;
  type: TimetableExceptionType;
  new_start_time: string | null;
  new_end_time: string | null;
  new_room: string | null;
  reason: string | null;
  version: number;
  created_at: string;
  updated_at: string;
};

export type TimetableClassLabel = {
  entryId: string;
  subjectName: string;
  facultyName: string;
  programmeName: string;
  batchName: string;
  semesterName: string;
  sectionName: string;
  campusName: string | null;
};

export type EffectiveOccurrence = {
  entryId: string;
  assignmentId: string;
  date: string;
  startTime: string;
  endTime: string;
  room: string | null;
  status: "SCHEDULED" | "CANCELLED" | "RESCHEDULED";
  /** Persisted timetable_entries.status — DRAFT is faculty-visible; students never receive drafts. */
  publicationStatus: "DRAFT" | "PUBLISHED";
  subjectName: string;
  facultyName: string;
  programmeName: string;
  batchName: string;
  semesterName: string;
  sectionName: string;
  campusName: string | null;
};

export type TimetableChangeEvent =
  | "TIMETABLE_CREATED"
  | "TIMETABLE_UPDATED"
  | "TIMETABLE_PUBLISHED"
  | "TIMETABLE_ARCHIVED"
  | "TIMETABLE_CANCELLED"
  | "TIMETABLE_RESCHEDULED";

export type TimetableChangeContext = {
  eventType: TimetableChangeEvent;
  timetableEntryId: string;
  notified: boolean;
  affectedRecipientCount: number | null;
  assignmentIds: string[];
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
  affectedDate: string | null;
  ctaPath: string;
  note: string;
};

export type TimetableListQuery = {
  page: number;
  pageSize: number;
  programmeId?: string;
  batchId?: string;
  semesterId?: string;
  sectionId?: string;
  subjectId?: string;
  facultyProfileId?: string;
  status?: TimetableStatus | "ALL";
  scheduleType?: TimetableScheduleType | "ALL";
  date?: string;
};

export type ConflictKind = "SECTION" | "FACULTY" | "ROOM";

export type TimetableConflict = {
  kind: ConflictKind;
  message: string;
};

export type TodaysClassesMetric = {
  timezoneConfigured: boolean;
  count: number | null;
  items: EffectiveOccurrence[];
};
