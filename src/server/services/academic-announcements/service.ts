import "server-only";

import {
  type AcademicAnnouncementsListResult,
  type AcademicAnnouncementsPersistence,
  type AcademicAnnouncementsService,
} from "@/lib/academic/announcements-service-contract";
import { mapAcademicAnnouncementsDbError } from "@/lib/academic/announcements-db-errors";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { validateAcademicAnnouncementCreateInput } from "@/lib/validation/academic-announcements";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AcademicAnnouncement,
  AcademicAnnouncementAccessRole,
  AcademicAnnouncementAudience,
  AcademicAnnouncementCreateInput,
  AcademicAnnouncementFilters,
  AcademicAnnouncementStatus,
} from "@/types/academic-announcements";

type AnnouncementRow = {
  id: string;
  institution_id: string;
  title: string;
  body: string;
  audience_type: string;
  programme_id: string | null;
  batch_id: string | null;
  semester_id: string | null;
  section_id: string | null;
  status: string;
  created_by: string;
  created_at: string;
  published_at: string | null;
  expires_at: string | null;
};

function audienceScopeIdFromRow(row: AnnouncementRow): string | null {
  switch (row.audience_type) {
    case "PROGRAMME":
      return row.programme_id;
    case "BATCH":
      return row.batch_id;
    case "SEMESTER":
      return row.semester_id;
    case "SECTION":
      return row.section_id;
    default:
      return null;
  }
}

function toAnnouncement(row: AnnouncementRow): AcademicAnnouncement {
  return {
    id: row.id,
    institutionId: row.institution_id,
    title: row.title,
    body: row.body,
    audience: row.audience_type as AcademicAnnouncementAudience,
    audienceScopeId: audienceScopeIdFromRow(row),
    status: row.status as AcademicAnnouncementStatus,
    createdBy: row.created_by,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    expiresAt: row.expires_at,
  };
}

async function resolveScopeIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: AcademicAnnouncementCreateInput,
): Promise<{
  programmeId: string | null;
  batchId: string | null;
  semesterId: string | null;
  sectionId: string | null;
} | { error: string }> {
  const scopeId = input.audienceScopeId?.trim() || null;
  if (
    input.audience === "ALL_ACADEMICS" ||
    input.audience === "FACULTY" ||
    input.audience === "STUDENTS"
  ) {
    return { programmeId: null, batchId: null, semesterId: null, sectionId: null };
  }
  if (!scopeId) {
    return { error: "Audience scope is required for this target." };
  }

  if (input.audience === "PROGRAMME") {
    return { programmeId: scopeId, batchId: null, semesterId: null, sectionId: null };
  }
  if (input.audience === "BATCH") {
    const { data, error } = await supabase
      .from("batches")
      .select("id, programme_id")
      .eq("id", scopeId)
      .maybeSingle();
    if (error || !data) return { error: "Batch scope could not be resolved." };
    return {
      programmeId: String(data.programme_id),
      batchId: String(data.id),
      semesterId: null,
      sectionId: null,
    };
  }
  if (input.audience === "SEMESTER") {
    const { data, error } = await supabase
      .from("semesters")
      .select("id, batch_id, batches(programme_id)")
      .eq("id", scopeId)
      .maybeSingle();
    if (error || !data) return { error: "Semester scope could not be resolved." };
    const batches = data.batches as { programme_id?: string } | { programme_id?: string }[] | null;
    const batch = Array.isArray(batches) ? batches[0] : batches;
    return {
      programmeId: batch?.programme_id ? String(batch.programme_id) : null,
      batchId: String(data.batch_id),
      semesterId: String(data.id),
      sectionId: null,
    };
  }
  // SECTION
  const { data, error } = await supabase
    .from("sections")
    .select("id, semester_id, semesters(batch_id, batches(programme_id))")
    .eq("id", scopeId)
    .maybeSingle();
  if (error || !data) return { error: "Section scope could not be resolved." };
  const semesters = data.semesters as
    | { batch_id?: string; batches?: { programme_id?: string } | { programme_id?: string }[] }
    | Array<{ batch_id?: string; batches?: { programme_id?: string } | { programme_id?: string }[] }>
    | null;
  const semester = Array.isArray(semesters) ? semesters[0] : semesters;
  const batches = semester?.batches;
  const batch = Array.isArray(batches) ? batches[0] : batches;
  return {
    programmeId: batch?.programme_id ? String(batch.programme_id) : null,
    batchId: semester?.batch_id ? String(semester.batch_id) : null,
    semesterId: String(data.semester_id),
    sectionId: String(data.id),
  };
}

export function getAcademicAnnouncementsService(): AcademicAnnouncementsService {
  return {
    persistence(): AcademicAnnouncementsPersistence {
      if (!isPublicSupabaseConfigured()) return "NOT_CONFIGURED";
      return "READY";
    },

    async listAnnouncements(
      _role: AcademicAnnouncementAccessRole,
      filters?: AcademicAnnouncementFilters,
    ): Promise<AcademicAnnouncementsListResult> {
      if (!isPublicSupabaseConfigured()) {
        return {
          persistence: "NOT_CONFIGURED",
          items: [],
          message: "Announcements is unavailable until Supabase is configured.",
        };
      }
      const supabase = await createAuthenticatedServerClient();
      let query = supabase
        .from("academic_announcements")
        .select(
          "id, institution_id, title, body, audience_type, programme_id, batch_id, semester_id, section_id, status, created_by, created_at, published_at, expires_at",
        )
        .order("created_at", { ascending: false })
        .limit(200);

      if (filters?.status) query = query.eq("status", filters.status);
      if (filters?.audience) query = query.eq("audience_type", filters.audience);
      const searchFilters = postgrestIlikeOr(["title", "body"], filters?.q);
      if (searchFilters) query = query.or(searchFilters);

      const { data, error } = await query;
      if (error) {
        return {
          persistence: "READY",
          items: [],
          message: "Announcements could not be loaded.",
        };
      }
      return {
        persistence: "READY",
        items: (data ?? []).map((row) => toAnnouncement(row as AnnouncementRow)),
        message: null,
      };
    },

    async getAnnouncement(_role, announcementId) {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase
        .from("academic_announcements")
        .select(
          "id, institution_id, title, body, audience_type, programme_id, batch_id, semester_id, section_id, status, created_by, created_at, published_at, expires_at",
        )
        .eq("id", announcementId)
        .maybeSingle();
      if (error) return mapAcademicAnnouncementsDbError(error);
      if (!data) {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_NOT_FOUND",
          message: "This announcement could not be found.",
        };
      }
      return { ok: true, data: toAnnouncement(data as AnnouncementRow) };
    },

    async createDraft(role, input) {
      if (role === "FACULTY" || role === "STUDENT") {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_FORBIDDEN",
          message: "You are not allowed to create academic announcements.",
        };
      }
      const issues = validateAcademicAnnouncementCreateInput(input);
      if (issues.length > 0) {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_VALIDATION",
          message: issues[0]?.message ?? "Announcement input is invalid.",
        };
      }
      const supabase = await createAuthenticatedServerClient();
      const scope = await resolveScopeIds(supabase, input);
      if ("error" in scope) {
        return { ok: false, code: "ANNOUNCEMENTS_VALIDATION", message: scope.error };
      }
      const { data, error } = await supabase.rpc("create_academic_announcement", {
        p_title: input.title,
        p_body: input.body,
        p_audience_type: input.audience,
        p_programme_id: scope.programmeId,
        p_batch_id: scope.batchId,
        p_semester_id: scope.semesterId,
        p_section_id: scope.sectionId,
        p_expires_at: input.expiresAt ?? null,
      });
      if (error) return mapAcademicAnnouncementsDbError(error);
      return { ok: true, data: toAnnouncement(data as AnnouncementRow) };
    },

    async updateDraft(role, announcementId, input) {
      if (role === "FACULTY" || role === "STUDENT") {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_FORBIDDEN",
          message: "You are not allowed to update academic announcements.",
        };
      }
      const issues = validateAcademicAnnouncementCreateInput(input);
      if (issues.length > 0) {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_VALIDATION",
          message: issues[0]?.message ?? "Announcement input is invalid.",
        };
      }
      const supabase = await createAuthenticatedServerClient();
      const scope = await resolveScopeIds(supabase, input);
      if ("error" in scope) {
        return { ok: false, code: "ANNOUNCEMENTS_VALIDATION", message: scope.error };
      }
      const { data, error } = await supabase.rpc("update_academic_announcement_draft", {
        p_id: announcementId,
        p_title: input.title,
        p_body: input.body,
        p_audience_type: input.audience,
        p_programme_id: scope.programmeId,
        p_batch_id: scope.batchId,
        p_semester_id: scope.semesterId,
        p_section_id: scope.sectionId,
        p_expires_at: input.expiresAt ?? null,
      });
      if (error) return mapAcademicAnnouncementsDbError(error);
      return { ok: true, data: toAnnouncement(data as AnnouncementRow) };
    },

    async publish(role, announcementId) {
      if (role === "FACULTY" || role === "STUDENT") {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_FORBIDDEN",
          message: "You are not allowed to publish academic announcements.",
        };
      }
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("publish_academic_announcement", {
        p_id: announcementId,
      });
      if (error) return mapAcademicAnnouncementsDbError(error);
      return { ok: true, data: toAnnouncement(data as AnnouncementRow) };
    },

    async archive(role, announcementId) {
      if (role === "FACULTY" || role === "STUDENT") {
        return {
          ok: false,
          code: "ANNOUNCEMENTS_FORBIDDEN",
          message: "You are not allowed to archive academic announcements.",
        };
      }
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("archive_academic_announcement", {
        p_id: announcementId,
      });
      if (error) return mapAcademicAnnouncementsDbError(error);
      return { ok: true, data: toAnnouncement(data as AnnouncementRow) };
    },
  };
}
