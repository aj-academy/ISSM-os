import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorDocumentsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadDocumentsListPage(session, "FACULTY_COORDINATOR");

  return (
    <DashboardShell
      title="Documents"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="documents"
    >
      <DocumentsWorkspace {...data} />
    </DashboardShell>
  );
}
