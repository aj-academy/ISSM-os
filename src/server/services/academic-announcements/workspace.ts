import "server-only";

import type { SessionUser } from "@/server/authz/require-user";
import type {
  AcademicAnnouncement,
  AcademicAnnouncementAccessRole,
  AcademicAnnouncementAudience,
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
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type AnnouncementScopeOption = {
  audience: Extract<AcademicAnnouncementAudience, "PROGRAMME" | "BATCH" | "SEMESTER" | "SECTION">;
  id: string;
  label: string;
};

export type AnnouncementsPageData = {
  role: AcademicAnnouncementAccessRole;
  persistence: AcademicAnnouncementsPersistence;
  items: AcademicAnnouncement[];
  message: string | null;
  canCreate: boolean;
  canPublish: boolean;
  composeEnabled: boolean;
  audiences: Array<{ value: string; label: string }>;
  scopeOptions: AnnouncementScopeOption[];
  notificationsHref: string;
};

async function loadAnnouncementScopeOptions(
  role: AcademicAnnouncementAccessRole,
): Promise<AnnouncementScopeOption[]> {
  if (role !== "ACADEMIC_ADMIN" && role !== "FACULTY_COORDINATOR") return [];
  const supabase = await createAuthenticatedServerClient();
  const [programmes, batches, semesters, sections] = await Promise.all([
    supabase.from("programmes").select("id, code, name").eq("status", "ACTIVE").order("name").limit(200),
    supabase.from("batches").select("id, name").eq("status", "ACTIVE").order("name").limit(200),
    supabase.from("semesters").select("id, name").eq("status", "ACTIVE").order("sequence_no").limit(200),
    supabase.from("sections").select("id, name").eq("status", "ACTIVE").order("name").limit(400),
  ]);

  return [
    ...(programmes.data ?? []).map((row) => ({
      audience: "PROGRAMME" as const,
      id: String(row.id),
      label: `${row.code} — ${row.name}`,
    })),
    ...(batches.data ?? []).map((row) => ({
      audience: "BATCH" as const,
      id: String(row.id),
      label: row.name,
    })),
    ...(semesters.data ?? []).map((row) => ({
      audience: "SEMESTER" as const,
      id: String(row.id),
      label: row.name,
    })),
    ...(sections.data ?? []).map((row) => ({
      audience: "SECTION" as const,
      id: String(row.id),
      label: row.name,
    })),
  ];
}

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
  const scopeOptions = canCreate ? await loadAnnouncementScopeOptions(role) : [];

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
    scopeOptions,
    notificationsHref,
  };
}
