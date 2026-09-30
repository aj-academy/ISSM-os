import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyDocumentsPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const data = await loadDocumentsListPage(session, "FACULTY");

  return (
    <DashboardShell
      title="Documents"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="documents"
    >
      <DocumentsWorkspace {...data} />
    </DashboardShell>
  );
}
