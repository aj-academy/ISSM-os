import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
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
  const data = await loadDocumentsListPage(session, "FACULTY", query, LIST_BASE);

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-[var(--issm-muted)]">
        Academic document requests are issued to students. This page keeps faculty personal files.
      </p>
      <DocumentsWorkspace {...data} />
    </div>
  );
}
