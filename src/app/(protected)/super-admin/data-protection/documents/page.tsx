import { Suspense } from "react";
import { DataProtectionDocumentsWorkspace } from "@/components/super-admin/data-protection-documents-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import {
  emptyDocumentRecoveryList,
  parseDocumentRecoverySort,
  parseDocumentRecoveryStatusFilter,
} from "@/lib/data-protection/document-recovery";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listDocumentRecovery } from "@/server/services/data-protection/document-recovery";
import { isDocumentRecoveryEnabled } from "@/server/services/data-protection/document-recovery-gate";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function DataProtectionDocumentsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const recoveryEnabled = isDocumentRecoveryEnabled();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const pageSize = 25;
  const institution = first(params.institution);

  let initial = emptyDocumentRecoveryList("OK", pageSize, 0);
  let loadError: string | undefined;
  if (recoveryEnabled) {
    try {
      initial = await listDocumentRecovery({
        search: first(params.q)?.trim() || undefined,
        institutionId: institution && institution !== "ALL" ? institution : undefined,
        status: parseDocumentRecoveryStatusFilter(first(params.status)),
        initiatedFrom: first(params.from) || undefined,
        initiatedTo: first(params.to) || undefined,
        sort: parseDocumentRecoverySort(first(params.sort)),
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Document recovery could not be loaded.";
    }
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Document Recovery"
      sidebarCurrent="data-protection-documents"
      description="Review Admissions documents removed by staff and restore them after verification. Permanent deletion is not available in this release."
    >
      <Suspense
        fallback={
          <p className="rounded-[12px] border border-[var(--issm-line)] bg-white px-4 py-8 text-center text-sm text-muted-foreground">
            Loading document recovery…
          </p>
        }
      >
        <DataProtectionDocumentsWorkspace
          initial={initial}
          loadError={loadError}
          page={page}
          pageSize={pageSize}
          enabled={recoveryEnabled}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
