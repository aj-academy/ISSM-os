import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/admin/documents";

export default async function AdminDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const query = parseDocumentsListQuery(params);
  const data = await loadDocumentsListPage(session, "ACADEMIC_ADMIN", query, LIST_BASE);

  return <DocumentsWorkspace {...data} initialOwnerKey={query.ownerKey} />;
}
