import { StudentComplianceWorkspace } from "@/components/academic-document-compliance/student-compliance-workspace";
import { parseComplianceChecklistQuery } from "@/lib/academic/document-compliance-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentCompliancePage } from "@/server/services/academic-document-compliance/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/student/documents";

export default async function StudentDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const params = await searchParams;
  const checklistQuery = parseComplianceChecklistQuery(params);
  const data = await loadStudentCompliancePage({
    session,
    listBasePath: LIST_BASE,
    searchParams: params,
    checklistQuery,
  });

  return <StudentComplianceWorkspace {...data} />;
}
