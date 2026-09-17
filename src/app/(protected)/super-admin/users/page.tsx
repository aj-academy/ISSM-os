import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listInstitutionUsers } from "@/server/services/global-admin/users";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminUsersPage() {
  const session = await guardGlobalSuperAdminRoute();
  let users: Awaited<ReturnType<typeof listInstitutionUsers>> = [];
  let loadError: string | undefined;
  try {
    users = await listInstitutionUsers();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Users could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Users"
      sidebarCurrent="users"
      description="Institution user directory. Role and module grants are managed from Admins and Module Access."
    >
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {!loadError && users.length === 0 ? (
        <p className="text-sm text-muted-foreground">No users found for this institution.</p>
      ) : null}
      {users.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Name</th>
                <th className="py-2 pr-3 font-medium">Email</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-b border-border/60">
                  <td className="py-2 pr-3">{user.full_name}</td>
                  <td className="py-2 pr-3">{user.email}</td>
                  <td className="py-2">{user.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </GlobalSuperAdminPageShell>
  );
}
