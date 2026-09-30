import type { NotificationEventKey } from "@/types/notifications";
import type {
  AcademicAnnouncementAudience,
  AcademicAnnouncementCreateInput,
} from "@/types/academic-announcements";

/**
 * Intent mapping onto the reserved ANNOUNCEMENT_PUBLISHED notification event key.
 * Fan-out still requires assignment-scoped recipients — not wired for free-form audiences yet.
 */
export type AcademicAnnouncementNotificationIntent = {
  eventKey: Extract<NotificationEventKey, "ANNOUNCEMENT_PUBLISHED">;
  title: string;
  body: string;
  audience: AcademicAnnouncementAudience;
  importance: "NORMAL" | "IMPORTANT";
};

export function buildAnnouncementPublishedIntent(
  input: Pick<AcademicAnnouncementCreateInput, "title" | "body" | "audience">,
): AcademicAnnouncementNotificationIntent {
  return {
    eventKey: "ANNOUNCEMENT_PUBLISHED",
    title: input.title.trim(),
    body: input.body.trim(),
    audience: input.audience,
    importance: "NORMAL",
  };
}

/** Free-form Academic audiences are not enforceable via assignment-only fan-out today. */
export function announcementAudienceSupportedWithoutSchema(
  audience: AcademicAnnouncementAudience,
) {
  void audience;
  return false;
}
