import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { selectActiveRecipientIds } from "@/lib/timetable/recipients";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { FacultyAssignment } from "@/types/academic-mapping";

export { selectActiveRecipientIds };

export async function previewPublishImpact(assignment: FacultyAssignment) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("count_timetable_notification_recipients", {
    p_faculty_assignment_id: assignment.id,
  });
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return {
    affectedStudentCount: Number(data ?? 0),
    hasFacultyRecipient: Number(data ?? 0) > 0,
    note: "Count only. Recipient user IDs are resolved server-side at publish time.",
  };
}
