import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorDocumentsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadDocumentsListPage(session, "FACULTY_COORDINATOR");

  return (
    <>

      <DocumentsWorkspace {...data} />
    
    </>
  );
}
