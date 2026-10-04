import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyDocumentsPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const data = await loadDocumentsListPage(session, "FACULTY");

  return (
    <>

      <DocumentsWorkspace {...data} />
    
    </>
  );
}
