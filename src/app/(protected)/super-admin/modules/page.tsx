import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { OS_MODULES, MODULE_LABEL } from "@/lib/modules/catalog";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminModulesPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Modules"
      sidebarCurrent="modules"
      description="Active product modules in ISSM College OS. Additional modules may appear after catalogue activation."
    >
      <ul className="space-y-2 text-sm">
        {OS_MODULES.map((code) => (
          <li key={code} className="rounded-md border border-border px-3 py-2">
            <span className="font-semibold">{MODULE_LABEL[code]}</span>
            <span className="ml-2 text-muted-foreground">{code}</span>
          </li>
        ))}
      </ul>
    </GlobalSuperAdminPageShell>
  );
}
