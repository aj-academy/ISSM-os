import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { academicsPath } from "@/lib/modules/paths";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/faculty/documents";

export default async function FacultyDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const query = parseDocumentsListQuery(params);
  const [data, deskAuth] = await Promise.all([
    loadDocumentsListPage(session, "FACULTY", query, LIST_BASE),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Documents"
      showBack={false}
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        <p className="text-[13px] text-[var(--issm-muted)]">
          Academic document requests are issued to students. This page keeps faculty personal files.
        </p>
        <DocumentsWorkspace {...data} deskAuthKey={deskAuth.authKey} embedded />
      </div>
    </AcademicsDeskPageChrome>
  );
}
