export type AcademicsHandoverWorkspaceStatus =
  | "AWAITING_SETUP"
  | "READY"
  | "ACTIVATED"
  | "EXCEPTIONS";

export type AcademicsHandoverHouseOption = {
  id: string;
  code: string;
  name: string;
  /** Current house mentor. Preview only — not stored on the student. */
  mentorName: string | null;
};

export type AcademicsAdmissionHandoverListItem = {
  confirmationId: string;
  handoverId: string | null;
  studentName: string;
  admissionNumber: string;
  applicationNumber: string;
  email: string;
  mobile: string | null;
  programmeId: string | null;
  programmeName: string;
  admissionDate: string | null;
  admissionStatus: string;
  handoverStatus: string | null;
  workspaceStatus: AcademicsHandoverWorkspaceStatus;
  mappingPresent: boolean;
  academicYearLabel: string | null;
  semesterName: string | null;
  sectionName: string | null;
  specializationName: string | null;
  studentProfileId: string | null;
  failureCode: string | null;
  failureReason: string | null;
  lastAttemptAt: string | null;
  readinessSummary: string;
  campusId: string | null;
  campusName: string | null;
  awardingUniversityName: string | null;
};

export type AcademicsAdmissionHandoverDetail = AcademicsAdmissionHandoverListItem & {
  linkedUserId: string | null;
  resolvedUserId: string | null;
  /** admission_student_handovers.user_id when the campus-scoped RPC returns it. */
  handoverUserId: string | null;
  registerNumberPreview: string | null;
  canActivate: boolean;
  mappingNote: string;
  /** Offering-mapping section on this campus. Not a free client section. */
  sectionId: string | null;
  houses: AcademicsHandoverHouseOption[];
  /** Section class teacher. Preview only — the student is not assigned to a teacher row. */
  classTeacherName: string | null;
};

export type AcademicsAdmissionHandoverListResult = {
  items: AcademicsAdmissionHandoverListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type AcademicsAdmissionHandoverActivateInput = {
  confirmationId: string;
  /** Rejected when it differs from the trusted Admissions user. Never trusted on its own. */
  userId?: string | null;
  /** Ignored. Campus always comes from resolveActorCampusId(). */
  campusId?: string | null;
  /** Refused. Finalize does not assign a house in the same transaction. */
  houseId?: string | null;
  /** Accepted only when it is the mapping section already resolved for this campus. */
  sectionId?: string | null;
};
