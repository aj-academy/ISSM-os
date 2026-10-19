import { Suspense } from "react";
import { DataProtectionRetentionWorkspace } from "@/components/super-admin/data-protection-retention-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  listLegalHolds,
  listRetentionPolicies,
} from "@/server/services/data-protection/retention-governance";
import { isRetentionGovernanceEnabled } from "@/server/services/data-protection/retention-governance-gate";

export const dynamic = "force-dynamic";

async function listInstitutionsForGovernance() {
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

export default async function DataProtectionRetentionPage() {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const enabled = isRetentionGovernanceEnabled();
  let policies: Awaited<ReturnType<typeof listRetentionPolicies>> = [];
  let holds: Awaited<ReturnType<typeof listLegalHolds>> = [];
  let institutions: Array<{ id: string; name: string }> = [];
  let loadError: string | undefined;

  if (enabled) {
    try {
      [policies, holds, institutions] = await Promise.all([
        listRetentionPolicies({ includeInactive: true }),
        listLegalHolds({}),
        listInstitutionsForGovernance(),
      ]);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Retention governance could not be loaded. Apply the Phase 5A migration first.";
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
          loadError={loadError}
          enabled={enabled}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
