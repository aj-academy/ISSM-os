import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsIntegrationHubWorkspace } from "@/components/admissions/integration-hub-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  ensureDefaultIntegrations,
  listIntegrations,
} from "@/server/services/admissions/integrations";

export const dynamic = "force-dynamic";

export default async function AdmissionsIntegrationsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let integrations: Awaited<ReturnType<typeof listIntegrations>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      integrations = await ensureDefaultIntegrations();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Integrations could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can view lead source integrations.";
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="Integrations"
      />

      <div className="space-y-6">
        <AdmissionsIntegrationHubWorkspace
          integrations={integrations}
          canConfigure={ctx.canManageLeadOps}
          configured={configured}
          loadError={loadError}
        />
      </div>
    </>
  );
}
