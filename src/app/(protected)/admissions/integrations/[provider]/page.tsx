import Link from "next/link";
import { notFound } from "next/navigation";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsIntegrationDetailWorkspace } from "@/components/admissions/integration-detail-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { resolveProviderFromSlug } from "@/lib/admissions/integration-hub-slug";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  ensureDefaultIntegrations,
  listFieldMappings,
  listIntakeHistory,
  listIntegrations,
  listProgrammeMappings,
} from "@/server/services/admissions/integrations";
import { listCanonicalProgrammeOptions } from "@/server/services/admissions/masters";

export const dynamic = "force-dynamic";

export default async function AdmissionsIntegrationProviderPage({
  params,
}: {
  params: Promise<{ provider: string }>;
}) {
  const { provider: providerSlug } = await params;
  const provider = resolveProviderFromSlug(providerSlug);
  if (!provider) notFound();

  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let integrations: Awaited<ReturnType<typeof listIntegrations>> = [];
  let recentEvents: Awaited<ReturnType<typeof listIntakeHistory>> = [];
  const fieldMappings: Record<string, Array<{ external_field: string; issm_field: string }>> = {};
  const programmeMappings: Record<
    string,
    Array<{
      id?: string;
      external_value: string;
      programme_id: string | null;
      admission_program_offering_id?: string | null;
      default_source?: string | null;
    }>
  > = {};
  let programmes: Array<{ id: string; name: string; code: string }> = [];

  const ensuredProviders = new Set([
    "META_LEAD_ADS",
    "GOOGLE_ADS_LEAD_FORMS",
    "GOOGLE_SHEETS",
    "WEBSITE_API",
  ]);

  if (configured && ctx.canManageLeadOps) {
    try {
      integrations =
        provider.dbProvider && ensuredProviders.has(provider.dbProvider)
          ? await ensureDefaultIntegrations()
          : await listIntegrations();
      const providerIntegrations = integrations.filter(
        (row) => provider.dbProvider != null && row.provider === provider.dbProvider,
      );

      await Promise.all(
        providerIntegrations.map(async (integration) => {
          const [fieldRows, programmeRows] = await Promise.all([
            listFieldMappings(integration.id),
            listProgrammeMappings(integration.id),
          ]);
          fieldMappings[integration.id] = fieldRows.map((row) => ({
            external_field: row.external_field as string,
            issm_field: row.issm_field as string,
          }));
          programmeMappings[integration.id] = programmeRows.map((row) => ({
            id: row.id as string | undefined,
            external_value: String(row.external_value ?? ""),
            programme_id: (row.programme_id as string | null) ?? null,
            admission_program_offering_id:
              (row.admission_program_offering_id as string | null) ?? null,
            default_source: (row.default_source as string | null) ?? null,
          }));
        }),
      );

      if (provider.dbProvider) {
        recentEvents = await listIntakeHistory({
          provider: provider.dbProvider,
          limit: 100,
        });
      }
    } catch {
      // Keep page usable with empty data; workspace shows honest empty / catalog states.
      integrations = [];
      recentEvents = [];
    }

    try {
      const options = await listCanonicalProgrammeOptions();
      programmes = options.map((row) => ({
        id: row.id,
        name: row.name,
        code: row.code,
      }));
    } catch {
      // Lead-ops users without setup access keep a programme-id text input in the UI.
      programmes = [];
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle={provider.name} pageSubtitle="Connection, mapping, test, and health" />

      <div className="space-y-6">
        <AdmissionsPageHeader
          title={provider.name}
          description={provider.description}
          breadcrumb={
            <Link href="/admissions/integrations" className="hover:underline">
              Integrations
            </Link>
          }
        />
        <AdmissionsIntegrationDetailWorkspace
          provider={provider}
          integrations={integrations}
          fieldMappings={fieldMappings}
          programmeMappings={programmeMappings}
          programmes={programmes}
          recentEvents={recentEvents}
          canConfigure={ctx.canManageLeadOps}
          configured={configured}
          institutionId={ctx.session.user.institution_id}
        />
      </div>
    </>
  );
}
