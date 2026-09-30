import "server-only";

import {
  ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE,
  type AcademicAnnouncementsListResult,
  type AcademicAnnouncementsMutationResult,
  type AcademicAnnouncementsPersistence,
  type AcademicAnnouncementsService,
} from "@/lib/academic/announcements-service-contract";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { validateAcademicAnnouncementCreateInput } from "@/lib/validation/academic-announcements";
import type {
  AcademicAnnouncement,
  AcademicAnnouncementAccessRole,
  AcademicAnnouncementCreateInput,
  AcademicAnnouncementFilters,
} from "@/types/academic-announcements";

function unavailableResult<T>(): AcademicAnnouncementsMutationResult<T> {
  return {
    ok: false,
    code: "ANNOUNCEMENTS_UNAVAILABLE",
    message: ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE,
  };
}

export function getAcademicAnnouncementsService(): AcademicAnnouncementsService {
  return {
    persistence(): AcademicAnnouncementsPersistence {
      if (!isPublicSupabaseConfigured()) return "NOT_CONFIGURED";
      return "UNAVAILABLE";
    },

    async listAnnouncements(
      _role: AcademicAnnouncementAccessRole,
      _filters?: AcademicAnnouncementFilters,
    ): Promise<AcademicAnnouncementsListResult> {
      const persistence = this.persistence();
      return {
        persistence,
        items: [],
        message:
          persistence === "NOT_CONFIGURED"
            ? "Announcements is unavailable until Supabase is configured."
            : ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE,
      };
    },

    async getAnnouncement(_role, _id): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>> {
      return unavailableResult();
    },

    async createDraft(
      role: AcademicAnnouncementAccessRole,
      input: AcademicAnnouncementCreateInput,
    ): Promise<AcademicAnnouncementsMutationResult<AcademicAnnouncement>> {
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
      return unavailableResult();
    },

    async publish(_role, _id) {
      return unavailableResult();
    },

    async archive(_role, _id) {
      return unavailableResult();
    },
  };
}
