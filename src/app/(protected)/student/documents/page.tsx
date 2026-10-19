import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/student/documents";

export default async function StudentDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const params = await searchParams;
  const query = parseDocumentsListQuery(params);
  const data = await loadDocumentsListPage(session, "STUDENT", query, LIST_BASE);

  return <DocumentsWorkspace {...data} />;
}
