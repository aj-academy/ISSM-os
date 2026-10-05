import { MarksHubView } from "@/components/academic-marks/marks-hub-view";
import type { MarksBucket } from "@/lib/academic/marks-ui";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorMarksPage({
  searchParams,
}: {
  searchParams: Promise<{ bucket?: string }>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadMarksListPage(session, "FACULTY_COORDINATOR");
  const { bucket } = await searchParams;
  const normalized =
    bucket === "internal" || bucket === "pgpm" || bucket === "assessment"
      ? (bucket as MarksBucket)
      : null;

  return <MarksHubView {...data} bucket={normalized} />;
}
