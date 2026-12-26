import { StudentOpportunityDetailWorkspace } from "@/components/placement/student-opportunity-detail-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  getStudentOpportunityDetail,
  type StudentOpportunityDetail,
} from "@/server/services/placement/registrations";

export const dynamic = "force-dynamic";

export default async function StudentOpportunityDetailPage({
  params,
}: {
  params: Promise<{ driveId: string }>;
}) {
  await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const { driveId } = await params;
  const configured = isPublicSupabaseConfigured();
  let detail: StudentOpportunityDetail | null = null;
  let loadError: string | undefined;

  if (!configured) {
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  } else {
    try {
      detail = await getStudentOpportunityDetail(driveId);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "This opportunity could not be loaded.";
    }
  }

  return <StudentOpportunityDetailWorkspace detail={detail} loadError={loadError} />;
}
