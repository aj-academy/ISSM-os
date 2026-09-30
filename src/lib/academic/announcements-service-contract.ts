import type {
  AcademicAnnouncement,
  AcademicAnnouncementAccessRole,
  AcademicAnnouncementCreateInput,
  AcademicAnnouncementFilters,
} from "@/types/academic-announcements";

export type AcademicAnnouncementsPersistence = "READY" | "UNAVAILABLE" | "NOT_CONFIGURED";

export type AcademicAnnouncementsMutationErrorCode =
  | "ANNOUNCEMENTS_UNAVAILABLE"
  | "ANNOUNCEMENTS_FORBIDDEN"
  | "ANNOUNCEMENTS_NOT_FOUND"
  | "ANNOUNCEMENTS_VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR";

export type AcademicAnnouncementsMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: AcademicAnnouncementsMutationErrorCode; message: string };

export type AcademicAnnouncementsListResult = {
  persistence: AcademicAnnouncementsPersistence;
  items: AcademicAnnouncement[];
  message: string | null;
};

export type AcademicAnnouncementsService = {
  persistence(): AcademicAnnouncementsPersistence;
  listAnnouncements(
    role: AcademicAnnouncementAccessRole,
    filters?: AcademicAnnouncementFilters,
  ): Promise<AcademicAnnouncementsListResult>;
  getAnnouncement(
    role: AcademicAnnouncementAccessRole,
    announcementId: string,
  ): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>>;
  createDraft(
    role: AcademicAnnouncementAccessRole,
    input: AcademicAnnouncementCreateInput,
  ): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>>;
  updateDraft(
    role: AcademicAnnouncementAccessRole,
    announcementId: string,
    input: AcademicAnnouncementCreateInput,
  ): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>>;
  publish(
    role: AcademicAnnouncementAccessRole,
    announcementId: string,
  ): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>>;
  archive(
    role: AcademicAnnouncementAccessRole,
    announcementId: string,
  ): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>>;
};

export const ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE =
  "Academic Announcements persistence is not configured for this environment yet.";

export function canCreateAcademicAnnouncements(role: AcademicAnnouncementAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR";
}

export function canPublishAcademicAnnouncements(role: AcademicAnnouncementAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR";
}

export function canArchiveAcademicAnnouncements(role: AcademicAnnouncementAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR";
}

/** Faculty may read; creation is not granted unless product later proves assignment-scoped support. */
export function canReadAcademicAnnouncements(role: AcademicAnnouncementAccessRole) {
  return (
    role === "ACADEMIC_ADMIN" ||
    role === "FACULTY_COORDINATOR" ||
    role === "FACULTY" ||
    role === "STUDENT"
  );
}

export function facultyCanCreateAcademicAnnouncements() {
  return false;
}
