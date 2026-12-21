import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsLeadImportsWorkspace } from "@/components/admissions/lead-imports-workspace";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
} from "@/types/admissions";
import { canDeleteAdmissionsImportHistory, guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listEligibleCounsellors } from "@/server/services/admissions/lead-assignment";
import { listLeadImportBatches } from "@/server/services/admissions/lead-import";
import { listLeadSources } from "@/server/services/admissions/lead-sources";

export const dynamic = "force-dynamic";

async function LeadImportsStream({ initialView }: { initialView: "new" | "history" }) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let batches: Awaited<ReturnType<typeof listLeadImportBatches>> = [];
  let staffById = new Map<string, string>();
  let staffOptions: Array<{ id: string; full_name: string; email: string }> = [];
  let sources: Array<{ id: string; code: string; name: string; category: string; is_active: boolean }> =
    ADMISSION_LEAD_SOURCES.map((code) => ({
      id: code,
      code,
      name: code,
      category: "OTHER",
      is_active: true,
    }));

  if (configured) {
    try {
      const [batchRows, staff, catalogue] = await Promise.all([
        listLeadImportBatches(),
        listEligibleCounsellors(),
        listLeadSources({ activeOnly: true }).catch(() => []),
      ]);
      batches = batchRows;
      staffOptions = staff.map((person) => ({
        id: person.id,
        full_name: person.full_name,
        email: person.email,
      }));
      staffById = new Map(staff.map((person) => [person.id, person.full_name]));
      if (catalogue.length > 0) {
        sources = catalogue.map((row) => ({
          id: row.id,
          code: row.code,
          name: row.name,
          category: row.category,
          is_active: row.is_active,
        }));
      } else {
        sources = ADMISSION_LEAD_SOURCES.map((code) => ({
          id: code,
          code,
          name: ADMISSION_LEAD_SOURCE_LABELS[code],
          category: "OTHER",
          is_active: true,
        }));
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Import batches could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <AdmissionsLeadImportsWorkspace
      initialView={initialView}
      batches={batches}
      staffNamesById={Object.fromEntries(staffById)}
      staffOptions={staffOptions}
      sources={sources}
      canManageLeadOps={ctx.canManageLeadOps}
      canBulkImportLeads={ctx.canBulkImportLeads}
      canAssignLeads={ctx.canAssignLeads}
      canDeleteHistory={canDeleteAdmissionsImportHistory(ctx)}
      configured={configured}
      loadError={loadError}
      roleLabel={roleLabel}
      currentUserName={ctx.session.user.full_name ?? ctx.session.user.email ?? null}
    />
  );
}

export default async function AdmissionsLeadImportsPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const { view } = await searchParams;
  const initialView = view === "history" ? "history" : "new";
  return (
    <>
      <ShellPageChrome pageTitle="Lead Imports" />
      <Suspense fallback={<AdmissionsRoutePending label="Opening imports…" />}>
        <LeadImportsStream initialView={initialView} />
      </Suspense>
    </>
  );
}
