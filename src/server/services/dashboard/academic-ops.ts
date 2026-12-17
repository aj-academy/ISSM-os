import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export type AcademicOpsMarksSummary = {
  notStarted: number;
  draft: number;
  submitted: number;
  locked: number;
  published: number;
};

export type AcademicOpsSnapshot = {
  unreadNotifications: number;
  upcomingAssessments: number;
  marks: AcademicOpsMarksSummary;
  publishedResults: number | null;
};

async function countExact(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>,
) {
  const { count, error } = await query;
  if (error) return 0;
  return count ?? 0;
}

/**
 * Bounded parallel counts for dashboard widgets. Relies on authenticated RLS.
 * Failed counts degrade to zero — never invents metrics.
 */
export async function loadAcademicOpsSnapshot(
  supabase: SupabaseClient,
  options?: {
    userId?: string;
    campusId?: string | null;
    /** When set, upcoming assessments use student-visible statuses only. */
    studentVisibleUpcoming?: boolean;
    /**
     * Student home hides the marks workflow. Skip those five exact counts.
     * Faculty and admin keep the default.
     */
    includeMarksBreakdown?: boolean;
  },
): Promise<Omit<AcademicOpsSnapshot, "publishedResults"> & { publishedResults?: undefined }> {
  const nowIso = new Date().toISOString();
  const assessmentSelect = options?.campusId ? "id, sections!inner(campus_id)" : "id";
  const countAssessments = () => {
    let q = supabase.from("academic_assessments").select(assessmentSelect, { count: "exact", head: true });
    if (options?.campusId) {
      q = q.eq("sections.campus_id", options.campusId);
    }
    return q;
  };

  const unreadPromise = options?.userId
    ? countExact(
        supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", options.userId)
          .is("read_at", null),
      )
    : Promise.resolve(0);

  const upcomingPromise = options?.studentVisibleUpcoming
    ? countExact(
        countAssessments()
          .in("status", ["SCHEDULED", "COMPLETED", "CANCELLED"])
          .gte("starts_at", nowIso),
      )
    : countExact(countAssessments().eq("status", "SCHEDULED").gte("starts_at", nowIso));

  const includeMarks = options?.includeMarksBreakdown !== false;
  const [
    unreadNotifications,
    upcomingAssessments,
    notStarted,
    draft,
    submitted,
    locked,
    published,
  ] = await Promise.all([
    unreadPromise,
    upcomingPromise,
    includeMarks
      ? countExact(countAssessments().eq("status", "COMPLETED").is("marks_status", null))
      : Promise.resolve(0),
    includeMarks
      ? countExact(countAssessments().eq("status", "COMPLETED").eq("marks_status", "DRAFT"))
      : Promise.resolve(0),
    includeMarks
      ? countExact(countAssessments().eq("status", "COMPLETED").eq("marks_status", "SUBMITTED"))
      : Promise.resolve(0),
    includeMarks
      ? countExact(countAssessments().eq("status", "COMPLETED").eq("marks_status", "LOCKED"))
      : Promise.resolve(0),
    includeMarks
      ? countExact(
          countAssessments().eq("status", "COMPLETED").not("results_published_at", "is", null),
        )
      : Promise.resolve(0),
  ]);

  return {
    unreadNotifications,
    upcomingAssessments,
    marks: { notStarted, draft, submitted, locked, published },
  };
}

export function emptyAcademicOpsSnapshot(): AcademicOpsSnapshot {
  return {
    unreadNotifications: 0,
    upcomingAssessments: 0,
    marks: { notStarted: 0, draft: 0, submitted: 0, locked: 0, published: 0 },
    publishedResults: null,
  };
}
