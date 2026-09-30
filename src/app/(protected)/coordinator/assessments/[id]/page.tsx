import { AssessmentDetailView } from "@/components/academic-assessments/assessment-views";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import {
  COORDINATOR_ASSESSMENTS_PATH,
  parseAssessmentDialogAction,
} from "@/lib/academic/assessment-ui";
import {
  academicAssessmentActionHandlers,
} from "@/server/actions/academic-assessment-handlers";
import { submitAcademicAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentDetailPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAssessmentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const { id } = await params;
  const query = await searchParams;
  const data = await loadAssessmentDetailPage(session, id);

  return (
    <DashboardShell
      title="Assessment"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentDetailView
        role="FACULTY_COORDINATOR"
        basePath={COORDINATOR_ASSESSMENTS_PATH}
        id={id}
        editRequested={query.mode === "edit"}
        initialDialog={parseAssessmentDialogAction(query.action)}
        onSubmit={submitAcademicAssessmentFormAction}
        handlers={academicAssessmentActionHandlers}
        {...data}
      />
    </DashboardShell>
  );
}
