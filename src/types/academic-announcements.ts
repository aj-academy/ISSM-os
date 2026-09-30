/**
 * Academic Announcements domain contracts (code-only foundation).
 * CRUD persistence is deferred — inbox fan-out exists but no announcement entity.
 */

export const ACADEMIC_ANNOUNCEMENT_AUDIENCES = [
  "ALL_ACADEMICS",
  "PROGRAMME",
  "BATCH",
  "SEMESTER",
  "SECTION",
  "FACULTY",
  "STUDENTS",
] as const;
export type AcademicAnnouncementAudience = (typeof ACADEMIC_ANNOUNCEMENT_AUDIENCES)[number];

export const ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS: Record<AcademicAnnouncementAudience, string> = {
  ALL_ACADEMICS: "All academics",
  PROGRAMME: "Programme",
  BATCH: "Batch",
  SEMESTER: "Semester",
  SECTION: "Section",
  FACULTY: "Faculty",
  STUDENTS: "Students",
};

/** Minimal intended lifecycle; not backed by Academics tables yet. */
export const ACADEMIC_ANNOUNCEMENT_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type AcademicAnnouncementStatus = (typeof ACADEMIC_ANNOUNCEMENT_STATUSES)[number];

export const ACADEMIC_ANNOUNCEMENT_STATUS_LABELS: Record<AcademicAnnouncementStatus, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

export const ACADEMIC_ANNOUNCEMENT_ACCESS_ROLES = [
  "ACADEMIC_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
  "STUDENT",
] as const;
export type AcademicAnnouncementAccessRole = (typeof ACADEMIC_ANNOUNCEMENT_ACCESS_ROLES)[number];

export type AcademicAnnouncement = {
  id: string;
  institutionId: string;
  title: string;
  body: string;
  audience: AcademicAnnouncementAudience;
  audienceScopeId: string | null;
  status: AcademicAnnouncementStatus;
  createdBy: string;
  createdAt: string;
  publishedAt: string | null;
  expiresAt: string | null;
};

export type AcademicAnnouncementCreateInput = {
  title: string;
  body: string;
  audience: AcademicAnnouncementAudience;
  audienceScopeId?: string | null;
  expiresAt?: string | null;
};

export type AcademicAnnouncementFilters = {
  status?: AcademicAnnouncementStatus;
  audience?: AcademicAnnouncementAudience;
  q?: string;
};
