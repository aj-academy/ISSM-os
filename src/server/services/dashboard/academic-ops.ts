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
    /** When set, upcoming assessments use student-visible statuses only. */
    studentVisibleUpcoming?: boolean;
  },
): Promise<Omit<AcademicOpsSnapshot, "publishedResults"> & { publishedResults?: undefined }> {
  const nowIso = new Date().toISOString();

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
        supabase
          .from("academic_assessments")
          .select("id", { count: "exact", head: true })
          .in("status", ["SCHEDULED", "COMPLETED", "CANCELLED"])
          .gte("starts_at", nowIso),
      )
    : countExact(
        supabase
          .from("academic_assessments")
          .select("id", { count: "exact", head: true })
          .eq("status", "SCHEDULED")
          .gte("starts_at", nowIso),
      );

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
    countExact(
      supabase
        .from("academic_assessments")
        .select("id", { count: "exact", head: true })
        .eq("status", "COMPLETED")
        .is("marks_status", null),
    ),
    countExact(
      supabase
        .from("academic_assessments")
        .select("id", { count: "exact", head: true })
        .eq("status", "COMPLETED")
        .eq("marks_status", "DRAFT"),
    ),
    countExact(
      supabase
        .from("academic_assessments")
        .select("id", { count: "exact", head: true })
        .eq("status", "COMPLETED")
        .eq("marks_status", "SUBMITTED"),
    ),
    countExact(
      supabase
        .from("academic_assessments")
        .select("id", { count: "exact", head: true })
        .eq("status", "COMPLETED")
        .eq("marks_status", "LOCKED"),
    ),
    countExact(
      supabase
        .from("academic_assessments")
        .select("id", { count: "exact", head: true })
        .eq("status", "COMPLETED")
        .not("results_published_at", "is", null),
    ),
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
