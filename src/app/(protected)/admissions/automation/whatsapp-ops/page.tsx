import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { WhatsAppOpsWorkspace } from "@/components/admissions/automation/whatsapp-ops-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getWhatsAppOpsDashboard } from "@/server/services/admissions/communications/whatsapp-ops";

export const dynamic = "force-dynamic";

export default async function AdmissionsWhatsAppOpsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; from?: string; to?: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;

  let loadError: string | undefined;
  let dashboard: Awaited<ReturnType<typeof getWhatsAppOpsDashboard>> | null = null;

  if (configured && ctx.canManageLeadOps) {
    try {
      dashboard = await getWhatsAppOpsDashboard({
        status: params.status ?? "ALL",
        q: params.q ?? "",
        from: params.from ?? null,
        to: params.to ?? null,
        limit: 50,
        offset: 0,
      });
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "WhatsApp operations could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can view WhatsApp operations.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="WhatsApp ops" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="WhatsApp Operations"
          description="Monitoring, failure recovery, webhook ledger, and kill-switch status. Does not enable live Meta sending."
        />
        <AutomationNav current="whatsapp-ops" />
        {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
        <WhatsAppOpsWorkspace
          dashboard={dashboard}
          canManage={ctx.canManageLeadOps}
          statusFilter={params.status ?? "ALL"}
          q={params.q ?? ""}
          from={params.from ?? ""}
          to={params.to ?? ""}
        />
      </AutomationShell>
    </>
  );
}
