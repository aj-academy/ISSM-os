import "server-only";

import { currentPlacementOf, previousEnrolmentCount } from "@/lib/dashboard/aggregates";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { nameOf } from "@/server/services/dashboard/counts";
import {
  emptyAcademicOpsSnapshot,
  loadAcademicOpsSnapshot,
} from "@/server/services/dashboard/academic-ops";
import { emptyTodaysClasses, loadTodaysClassesMetric } from "@/server/services/dashboard/todays-classes";
import { listStudentPublishedResults } from "@/server/services/academic-marks/service";
import type { StudentDashboardDto } from "@/types/dashboard";

export async function getStudentDashboard(): Promise<StudentDashboardDto> {
  if (!isPublicSupabaseConfigured()) {
    return emptyStudentDashboard();
  }
  const session = await requireRole(["STUDENT"]);
  const supabase = await createAuthenticatedServerClient();
  const profilePromise = supabase
    .from("student_profiles")
    .select("id, full_name, register_number, status")
    .eq("user_id", session.user.id)
    .maybeSingle();
  const todaysClassesPromise = loadTodaysClassesMetric(session.user.institution_id);
  const academicOpsPromise = loadAcademicOpsSnapshot(supabase, {
    userId: session.user.id,
    studentVisibleUpcoming: true,
    includeMarksBreakdown: false,
  });
  const publishedResultsPromise = listStudentPublishedResults().catch(() => []);
  const { data: profile, error: profileError } = await profilePromise;
  if (profileError) {
    void todaysClassesPromise.catch(() => undefined);
    void academicOpsPromise.catch(() => undefined);
    throw new AppError("INTERNAL_ERROR");
  }
  if (!profile) {
    void academicOpsPromise.catch(() => undefined);
    const todaysMetric = await todaysClassesPromise.catch(() => emptyTodaysClasses());
    return {
      studentName: session.user.full_name,
      registerNumber: "",
      profileStatus: session.user.status,
      currentAcademicPlacement: null,
      previousEnrolmentCount: 0,
      todaysClasses: {
        timezoneConfigured: todaysMetric.timezoneConfigured,
        count: todaysMetric.timezoneConfigured ? 0 : null,
        classes: [],
      },
      academicOps: emptyAcademicOpsSnapshot(),
    };
  }

  const { data: enrolments, error } = await supabase
    .from("student_academic_enrolments")
    .select("status, programmes(name), batches(name), semesters(name), sections(name), specializations(name)")
    .eq("student_profile_id", profile.id)
    .order("effective_from", { ascending: false });
  if (error) {
    void todaysClassesPromise.catch(() => undefined);
    void academicOpsPromise.catch(() => undefined);
    throw new AppError("INTERNAL_ERROR");
  }

  const current = currentPlacementOf(enrolments ?? []);
  const [todaysClasses, academicOpsBase, publishedResults] = await Promise.all([
    todaysClassesPromise,
    academicOpsPromise,
    publishedResultsPromise,
  ]);

  return {
    studentName: profile.full_name,
    registerNumber: profile.register_number,
    profileStatus: profile.status,
    currentAcademicPlacement: current
      ? {
          programmeName: nameOf(current.programmes),
          batchName: nameOf(current.batches),
          semesterName: nameOf(current.semesters),
          sectionName: nameOf(current.sections),
          specializationName: nameOf(current.specializations, "") || null,
        }
      : null,
    previousEnrolmentCount: previousEnrolmentCount(enrolments ?? []),
    todaysClasses,
    academicOps: {
      ...academicOpsBase,
      publishedResults: publishedResults.length,
    },
  };
}

export function emptyStudentDashboard(): StudentDashboardDto {
  return {
    studentName: "Student",
    registerNumber: "",
    profileStatus: "UNKNOWN",
    currentAcademicPlacement: null,
    previousEnrolmentCount: 0,
    todaysClasses: emptyTodaysClasses(),
    academicOps: emptyAcademicOpsSnapshot(),
  };
}
