import { Suspense } from "react";
import { DataProtectionRetentionWorkspace } from "@/components/super-admin/data-protection-retention-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { GovernanceReport } from "@/lib/data-protection/governance-report";
import {
  listGovernanceInstitutions,
  listGovernanceReport,
  listLegalHolds,
  listRetentionPolicies,
} from "@/server/services/data-protection/retention-governance";
import { isRetentionGovernanceEnabled } from "@/server/services/data-protection/retention-governance-gate";

export const dynamic = "force-dynamic";

async function listInstitutionsForGovernance() {
  // Prefer GSA SECURITY DEFINER RPC; fall back to table read when available.
  const fromRpc = await listGovernanceInstitutions().catch(() => []);
  if (fromRpc.length > 0) return fromRpc;

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("institutions")
    .select("id, name")
    .eq("status", "ACTIVE")
    .order("name");
  if (error) return [];
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? row.id),
  }));
}

function mergeInstitutionOptions(
  primary: Array<{ id: string; name: string }>,
  policies: Awaited<ReturnType<typeof listRetentionPolicies>>,
  holds: Awaited<ReturnType<typeof listLegalHolds>>,
) {
  const map = new Map<string, string>();
  for (const row of primary) {
    if (row.id) map.set(row.id, row.name || row.id);
  }
  for (const policy of policies) {
    if (policy.institutionId) {
      map.set(policy.institutionId, policy.institutionName || policy.institutionId);
    }
  }
  for (const hold of holds) {
    if (hold.institutionId) {
      map.set(hold.institutionId, hold.institutionName || hold.institutionId);
    }
  }
  return [...map.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export default async function DataProtectionRetentionPage() {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const enabled = isRetentionGovernanceEnabled();
  let policies: Awaited<ReturnType<typeof listRetentionPolicies>> = [];
  let holds: Awaited<ReturnType<typeof listLegalHolds>> = [];
  let institutions: Array<{ id: string; name: string }> = [];
  let report: GovernanceReport | null = null;
  let loadError: string | undefined;

  if (enabled) {
    try {
      const [policyRows, holdRows, institutionRows, reportRow] = await Promise.all([
        listRetentionPolicies({ includeInactive: true }),
        listLegalHolds({}),
        listInstitutionsForGovernance(),
        listGovernanceReport({}).catch(() => null),
      ]);
      policies = policyRows;
      holds = holdRows;
      report = reportRow;
      // Prefer direct institution reads; fall back to SECURITY DEFINER policy/hold payloads
      // when PostgREST RLS hides the institutions table from the session client.
      institutions = mergeInstitutionOptions(institutionRows, policyRows, holdRows);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Retention governance could not be loaded. Apply the Phase 5A/5B migrations first.";
    }
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Retention & Legal Holds"
      sidebarCurrent="data-protection-retention"
      description="Configure institution retention policies and legal holds. Eligibility checks are read-only and never authorize physical deletion."
    >
      <Suspense
        fallback={
          <p className="rounded-[12px] border border-[var(--issm-line)] bg-white px-4 py-8 text-center text-sm text-muted-foreground">
            Loading retention governance…
          </p>
        }
      >
        <DataProtectionRetentionWorkspace
          policies={policies}
          holds={holds}
          institutions={institutions}
          report={report}
          loadError={loadError}
          enabled={enabled}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
