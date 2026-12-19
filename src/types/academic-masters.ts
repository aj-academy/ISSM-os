export const MASTER_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type MasterStatus = (typeof MASTER_STATUSES)[number];

export const ACADEMIC_TABS = [
  "programmes",
  "academic-years",
  "batches",
  "semesters",
  "sections",
  "subjects",
  "specializations",
] as const;

export type AcademicTab = (typeof ACADEMIC_TABS)[number];

/** Client-facing Setup tabs — Batch remains in schema but is not a top-level subsection. */
export const SETUP_NAV_TABS = [
  "programmes",
  "academic-years",
  "semesters",
  "sections",
  "subjects",
  "specializations",
] as const satisfies readonly AcademicTab[];

export type MasterEntityType =
  | "PROGRAMME"
  | "ACADEMIC_YEAR"
  | "BATCH"
  | "SEMESTER"
  | "SECTION"
  | "SUBJECT"
  | "SPECIALIZATION";

export type Programme = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  description: string | null;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type AcademicYear = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  starts_on: string;
  ends_on: string;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type Batch = {
  id: string;
  institution_id: string;
  programme_id: string;
  academic_year_id: string | null;
  name: string;
  code: string | null;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type Semester = {
  id: string;
  institution_id: string;
  programme_id: string;
  name: string;
  sequence_no: number;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type Section = {
  id: string;
  institution_id: string;
  batch_id: string;
  semester_id: string;
  name: string;
  code: string | null;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type Subject = {
  id: string;
  institution_id: string;
  programme_id: string;
  semester_id: string | null;
  code: string;
  name: string;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type Specialization = {
  id: string;
  institution_id: string;
  programme_id: string;
  code: string | null;
  name: string;
  status: MasterStatus;
  created_at: string;
  updated_at: string;
};

export type MasterOption = {
  id: string;
  label: string;
  programmeId?: string;
};

export type DeletedAcademicSetupRecord = {
  id: string;
  entity: string;
  category: string;
  name: string;
  code: string | null;
  campusId: string | null;
  campusName: string | null;
  deletedAt: string;
  deletedBy: string | null;
  deletedByName: string | null;
  deletionReason: string | null;
};
