import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { StudentComplianceWorkspace } from "@/components/academic-document-compliance/student-compliance-workspace";
import { academicsPath } from "@/lib/modules/paths";
import { parseComplianceChecklistQuery } from "@/lib/academic/document-compliance-query";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentCompliancePage } from "@/server/services/academic-document-compliance/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/student/documents";

export default async function StudentDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, params] = await Promise.all([guardRoleRoute(["STUDENT"]), searchParams]);
  const checklistQuery = parseComplianceChecklistQuery(params);
  const [data, deskAuth] = await Promise.all([
    loadStudentCompliancePage({
      session,
      listBasePath: LIST_BASE,
      searchParams: params,
      checklistQuery,
    }),
    resolveSoftDeskAuthStamp(session, { role: "STUDENT" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Documents"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
    >
      <StudentComplianceWorkspace {...data} deskAuthKey={deskAuth.authKey} />
    </AcademicsDeskPageChrome>
  );
}
