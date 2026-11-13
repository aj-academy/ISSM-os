import { ComplianceHub } from "@/components/academic-document-compliance/compliance-hub";
import { isLocalDemoPreviewEnabled } from "@/lib/academic/local-demo";
import {
  parseComplianceHubTab,
  parseComplianceQueueQuery,
  parseComplianceRequirementsQuery,
  parseComplianceTrackerQuery,
} from "@/lib/academic/document-compliance-query";
import { ACADEMIC_COMPLIANCE_HUB_TABS } from "@/types/academic-document-compliance";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadComplianceHubPage } from "@/server/services/academic-document-compliance/workspace";

export const dynamic = "force-dynamic";

const LIST_BASE = "/academics/admin/documents";

export default async function AdminDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const params = await searchParams;
  const tab = parseComplianceHubTab(params, ACADEMIC_COMPLIANCE_HUB_TABS, "tracker");
  const data = await loadComplianceHubPage({
    session,
    role: "ACADEMIC_ADMIN",
    listBasePath: LIST_BASE,
    searchParams: params,
    tab,
    requirementsQuery: parseComplianceRequirementsQuery({ ...params, tab: "requirements" }),
    trackerQuery: parseComplianceTrackerQuery({ ...params, tab: "tracker" }),
    queueQuery: parseComplianceQueueQuery({ ...params, tab: "queue" }),
    showRequirementsTab: true,
  });

  return <ComplianceHub {...data} localDemo={isLocalDemoPreviewEnabled()} />;
}
