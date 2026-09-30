import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

export default async function AdminDocumentsPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadDocumentsListPage(session, "ACADEMIC_ADMIN");

  return (
    <DashboardShell
      title="Documents"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="documents"
    >
      <DocumentsWorkspace {...data} />
    </DashboardShell>
  );
}
