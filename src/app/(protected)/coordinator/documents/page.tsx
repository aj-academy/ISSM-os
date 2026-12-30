import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { ComplianceHub } from "@/components/academic-document-compliance/compliance-hub";
import { academicsPath } from "@/lib/modules/paths";
import {
  parseComplianceHubTab,
  parseComplianceQueueQuery,
  parseComplianceRequirementsQuery,
  parseComplianceTrackerQuery,
} from "@/lib/academic/document-compliance-query";
import { ACADEMIC_COMPLIANCE_HUB_TABS } from "@/types/academic-document-compliance";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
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
  // Documents home is the request tracker, matching Academic Admin. The file library is nested.
  const tab = parseComplianceHubTab(params, allowedTabs, "tracker");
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
  const deskAuth = await resolveSoftDeskAuthStamp(session, { role: "FACULTY_COORDINATOR" });

  return (
    <AcademicsDeskPageChrome
      title="Documents"
      backFallbackHref={academicsPath("/academics/coordinator")}
    >
      <ComplianceHub {...data} deskAuthKey={deskAuth.authKey} />
    </AcademicsDeskPageChrome>
  );
}
