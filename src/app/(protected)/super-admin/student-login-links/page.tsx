import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { StudentLoginLinksWorkspace } from "@/components/super-admin/student-login-links-workspace";
import { listStudentLoginLinks } from "@/server/services/student-management/login-links";

export const dynamic = "force-dynamic";

export default async function StudentLoginLinksPage() {
  const listed = await listStudentLoginLinks();
  return (
    <GlobalSuperAdminPageShell title="Student login links">
      <StudentLoginLinksWorkspace
        rows={listed.ok ? listed.rows : []}
        loadError={listed.ok ? null : listed.message}
      />
    </GlobalSuperAdminPageShell>
  );
}
