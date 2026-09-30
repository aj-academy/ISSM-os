import type { AcademicAnnouncementsMutationResult } from "@/lib/academic/announcements-service-contract";

type Mapped = Extract<AcademicAnnouncementsMutationResult<unknown>, { ok: false }>;

export function mapAcademicAnnouncementsDbError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): Mapped {
  const raw = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toUpperCase();
  const pgCode = error?.code ?? "";

  if (raw.includes("ANNOUNCEMENTS_FORBIDDEN") || raw.includes("PERMISSION DENIED") || pgCode === "42501") {
    return {
      ok: false,
      code: "ANNOUNCEMENTS_FORBIDDEN",
      message: "You do not have permission to perform this announcements action.",
    };
  }
  if (raw.includes("ANNOUNCEMENTS_NOT_FOUND") || pgCode === "PGRST116") {
    return {
      ok: false,
      code: "ANNOUNCEMENTS_NOT_FOUND",
      message: "This announcement could not be found.",
    };
  }
  if (
    raw.includes("ANNOUNCEMENTS_VALIDATION") ||
    raw.includes("ANNOUNCEMENTS_INVALID") ||
    raw.includes("ANNOUNCEMENTS_INVALID_TRANSITION")
  ) {
    return {
      ok: false,
      code: "ANNOUNCEMENTS_VALIDATION",
      message: "Announcement details are invalid or the workflow state changed.",
    };
  }
  return {
    ok: false,
    code: "ANNOUNCEMENTS_UNAVAILABLE",
    message: "Announcements could not be updated. Try again.",
  };
}
