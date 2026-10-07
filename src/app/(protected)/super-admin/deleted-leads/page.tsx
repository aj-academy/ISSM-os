import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listDeletedLeadsForSuperAdmin } from "@/server/services/admissions/leads";
import type { AdmissionDeletedLead } from "@/types/admissions";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminDeletedLeadsPage() {
  const session = await guardGlobalSuperAdminRoute();
  let rows: AdmissionDeletedLead[] = [];
  let loadError: string | undefined;
  try {
    rows = await listDeletedLeadsForSuperAdmin(200);
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Deleted leads could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Deleted Leads"
      sidebarCurrent="deleted-leads"
      description="Admissions retention archive for CRM leads removed from the Lead Command Desk. Active Admissions queues no longer show these records. Restore is not available in this release."
    >
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {!loadError && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No deleted leads retained yet.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Lead</th>
                <th className="py-2 pr-3 font-medium">Contact</th>
                <th className="py-2 pr-3 font-medium">Source</th>
                <th className="py-2 pr-3 font-medium">Status before</th>
                <th className="py-2 pr-3 font-medium">Deleted by</th>
                <th className="py-2 font-medium">Deleted at</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium text-foreground">{row.display_name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{row.lead_number}</div>
                  </td>
                  <td className="py-2 pr-3">
                    <div>{row.mobile || "—"}</div>
                    <div className="text-xs text-muted-foreground">{row.email || "—"}</div>
                  </td>
                  <td className="py-2 pr-3">{row.source || "—"}</td>
                  <td className="py-2 pr-3">{row.status_before}</td>
                  <td className="py-2 pr-3">{row.deleted_by_name || "—"}</td>
                  <td className="py-2 whitespace-nowrap">
                    {formatAdmissionDateTime(row.deleted_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </GlobalSuperAdminPageShell>
  );
}
