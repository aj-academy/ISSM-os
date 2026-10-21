import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { AutomationOperationsWorkspace } from "@/components/admissions/automation/operations-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  type AdmissionCommunicationChannel,
  type AdmissionCommunicationJobStatus,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listCommunicationJobs } from "@/server/services/admissions/communications/jobs";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationOperationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; channel?: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const statusFilter = params.status ?? "ALL";
  const channelFilter = params.channel ?? "ALL";

  let loadError: string | undefined;
  let jobs: Awaited<ReturnType<typeof listCommunicationJobs>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      jobs = await listCommunicationJobs({
        status: statusFilter as AdmissionCommunicationJobStatus | "ALL",
        channel: channelFilter as AdmissionCommunicationChannel | "ALL",
        limit: 100,
      });
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Jobs could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can view operations.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="Operations" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="Communication Operations"
          description="Outbound job history. SENT means the email service accepted — not mailbox proof."
        />
        <AutomationNav current="operations" />
        {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
        <AutomationOperationsWorkspace
          jobs={jobs}
          canManage={ctx.canManageLeadOps}
          statusFilter={statusFilter}
          channelFilter={channelFilter}
        />
      </AutomationShell>
    </>
  );
}
