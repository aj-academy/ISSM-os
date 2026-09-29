import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { InterviewDetailWorkspace } from "@/components/admissions/interview-detail-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getOrCreateMyEvaluation } from "@/server/services/admissions/interview-evaluations";
import { getInterview } from "@/server/services/admissions/interviews";

export const dynamic = "force-dynamic";

export default async function AdmissionsInterviewDetailPage({
  params,
}: {
  params: Promise<{ interviewId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { interviewId } = await params;
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    notFound();
  }

  let detail: Awaited<ReturnType<typeof getInterview>>;
  try {
    detail = await getInterview(interviewId);
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const isAssigned = detail.panel.some(
    (member) =>
      member.user_id === ctx.session.user.id && member.status === "ACTIVE",
  );

  let myEvaluation: Awaited<ReturnType<typeof getOrCreateMyEvaluation>> | null = null;
  if (
    isAssigned &&
    ctx.canEvaluateInterviews &&
    (detail.interview.status === "SCHEDULED" || detail.interview.status === "IN_PROGRESS")
  ) {
    try {
      myEvaluation = await getOrCreateMyEvaluation(interviewId);
    } catch (error) {
      if (!(isAppError(error) && (error.code === "FORBIDDEN" || error.code === "VALIDATION_ERROR"))) {
        throw error;
      }
    }
  } else if (isAssigned) {
    myEvaluation =
      detail.evaluations.find(
        (evaluation) => evaluation.evaluator_user_id === ctx.session.user.id,
      ) ?? null;
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title={detail.interview.round_name ?? "Interview"}
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="interviews"
      module="ADMISSIONS"
      pageSubtitle={detail.interview.application_number ?? detail.interview.id}
      breadcrumbs={[
        { label: "Interviews", href: "/admissions/interviews" },
        { label: detail.interview.round_name ?? "Interview" },
      ]}
    >
      <InterviewDetailWorkspace
        detail={detail}
        institutionId={ctx.session.user.institution_id}
        myEvaluation={myEvaluation}
        criteria={detail.criteria}
        canManage={ctx.canManageInterviews}
        canEvaluate={ctx.canEvaluateInterviews}
        isAssigned={isAssigned}
        canSchedule={ctx.canScheduleInterviews}
      />
    </DashboardShell>
  );
}
