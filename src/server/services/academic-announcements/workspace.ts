import "server-only";

import type { SessionUser } from "@/server/authz/require-user";
import type {
  AcademicAnnouncement,
  AcademicAnnouncementAccessRole,
} from "@/types/academic-announcements";
import { getAcademicAnnouncementsService } from "@/server/services/academic-announcements/service";
import type { AcademicAnnouncementsPersistence } from "@/lib/academic/announcements-service-contract";
import {
  canCreateAcademicAnnouncements,
  canPublishAcademicAnnouncements,
  facultyCanCreateAcademicAnnouncements,
} from "@/lib/academic/announcements-service-contract";
import {
  ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS,
  ACADEMIC_ANNOUNCEMENT_AUDIENCES,
} from "@/types/academic-announcements";

export type AnnouncementsPageData = {
  role: AcademicAnnouncementAccessRole;
  persistence: AcademicAnnouncementsPersistence;
  items: AcademicAnnouncement[];
  message: string | null;
  canCreate: boolean;
  canPublish: boolean;
  composeEnabled: boolean;
  audiences: Array<{ value: string; label: string }>;
  notificationsHref: string;
};

export async function loadAnnouncementsListPage(
  _session: SessionUser,
  role: AcademicAnnouncementAccessRole,
): Promise<AnnouncementsPageData> {
  const service = getAcademicAnnouncementsService();
  const listed = await service.listAnnouncements(role);
  const canCreate =
    role === "FACULTY"
      ? facultyCanCreateAcademicAnnouncements()
      : canCreateAcademicAnnouncements(role);
  const canPublish = canPublishAcademicAnnouncements(role);
  const notificationsHref =
    role === "ACADEMIC_ADMIN"
      ? "/academics/admin/notifications"
      : role === "FACULTY_COORDINATOR"
        ? "/academics/coordinator/notifications"
        : role === "FACULTY"
          ? "/academics/faculty/notifications"
          : "/academics/student/notifications";

  return {
    role,
    persistence: listed.persistence,
    items: listed.items,
    message: listed.message,
    canCreate,
    canPublish,
    composeEnabled: listed.persistence === "READY" && canCreate,
    audiences: ACADEMIC_ANNOUNCEMENT_AUDIENCES.map((value) => ({
      value,
      label: ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[value],
    })),
    notificationsHref,
  };
}
