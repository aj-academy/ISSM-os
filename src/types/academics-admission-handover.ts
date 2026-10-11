export type AcademicsHandoverWorkspaceStatus =
  | "AWAITING_SETUP"
  | "READY"
  | "ACTIVATED"
  | "EXCEPTIONS";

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
};

export type AcademicsAdmissionHandoverDetail = AcademicsAdmissionHandoverListItem & {
  linkedUserId: string | null;
  resolvedUserId: string | null;
  registerNumberPreview: string | null;
  canActivate: boolean;
  mappingNote: string;
};

export type AcademicsAdmissionHandoverListResult = {
  items: AcademicsAdmissionHandoverListItem[];
  total: number;
  page: number;
  pageSize: number;
};
