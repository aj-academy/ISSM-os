import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { FacultyDocumentsHub } from "@/components/academic-documents/faculty-documents-hub";
import { academicsPath } from "@/lib/modules/paths";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
import { parseTeachingMaterialsListQuery } from "@/lib/academic/teaching-materials-list-query";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDocumentsListPage } from "@/server/services/academic-documents/workspace";
import { loadFacultyTeachingMaterialsPage } from "@/server/services/academic-teaching-materials/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/faculty/documents";

export default async function FacultyDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const docsQuery = parseDocumentsListQuery(params);
  const tmQuery = parseTeachingMaterialsListQuery(params);
  const [teachingMaterials, personalDocuments, deskAuth] = await Promise.all([
    loadFacultyTeachingMaterialsPage(session, tmQuery),
    loadDocumentsListPage(session, "FACULTY", docsQuery, LIST_BASE),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Documents"
      showBack={false}
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <FacultyDocumentsHub
        teachingMaterials={teachingMaterials}
        personalDocuments={personalDocuments}
        deskAuthKey={deskAuth.authKey}
      />
    </AcademicsDeskPageChrome>
  );
}
