import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { ROLE_CODES } from "@/types/roles";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminRolesPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Roles"
      sidebarCurrent="roles"
      description="Application role codes. SUPER_ADMIN is deprecated in favour of GLOBAL_SUPER_ADMIN."
    >
      <ul className="space-y-2 text-sm">
        {ROLE_CODES.map((code) => (
          <li key={code} className="rounded-md border border-border px-3 py-2 font-mono text-xs">
            {code}
            {code === "SUPER_ADMIN" ? (
              <span className="ml-2 font-sans text-muted-foreground">deprecated</span>
            ) : null}
          </li>
        ))}
      </ul>
    </GlobalSuperAdminPageShell>
  );
}
