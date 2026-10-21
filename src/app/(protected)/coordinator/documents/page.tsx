import { ComplianceHub } from "@/components/academic-document-compliance/compliance-hub";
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

const LIST_BASE = "/academics/coordinator/documents";

export default async function CoordinatorDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const allowedTabs = ACADEMIC_COMPLIANCE_HUB_TABS.filter((tab) => tab !== "requirements");
  const tab = parseComplianceHubTab(params, allowedTabs, "repository");
  const data = await loadComplianceHubPage({
    session,
    role: "FACULTY_COORDINATOR",
    listBasePath: LIST_BASE,
    searchParams: params,
    tab,
    requirementsQuery: parseComplianceRequirementsQuery({ ...params, tab: "requirements" }),
    trackerQuery: parseComplianceTrackerQuery({ ...params, tab: "tracker" }),
    queueQuery: parseComplianceQueueQuery({ ...params, tab: "queue" }),
    showRequirementsTab: false,
  });

  return <ComplianceHub {...data} />;
}
