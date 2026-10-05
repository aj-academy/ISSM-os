import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

export default async function AdminDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ owner?: string }>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadDocumentsListPage(session, "ACADEMIC_ADMIN");
  const { owner } = await searchParams;

  return <DocumentsWorkspace {...data} initialOwnerKey={owner ?? ""} />;
}
