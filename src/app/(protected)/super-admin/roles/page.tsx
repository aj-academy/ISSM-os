import Link from "next/link";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminPermissionsWorkspace } from "@/components/super-admin/permissions-workspace";
import { SuperAdminRolesWorkspace } from "@/components/super-admin/roles-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { cn } from "@/lib/utils";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  getPermissionMatrix,
  listGovernanceRoles,
} from "@/server/services/global-admin/governance";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function GlobalSuperAdminRolesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const tab = first(params.tab) === "permissions" ? "permissions" : "roles";

  let roles: Awaited<ReturnType<typeof listGovernanceRoles>> = [];
  let matrix: Awaited<ReturnType<typeof getPermissionMatrix>> = {
    roleColumns: [],
    permissions: [],
  };
  let loadError: string | undefined;

  try {
    if (tab === "permissions") {
      matrix = await getPermissionMatrix();
    } else {
      roles = await listGovernanceRoles();
    }
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : tab === "permissions"
        ? "Permissions could not be loaded."
        : "Roles could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Roles & Permissions"
      sidebarCurrent="roles"
      description="Read-only catalogue of platform roles and the role–capability matrix."
    >
      <div className="mb-4 flex flex-wrap gap-2 border-b border-[var(--issm-line)] pb-2">
        {(
          [
            { key: "roles", label: "Roles", href: "/super-admin/roles" },
            { key: "permissions", label: "Permissions", href: "/super-admin/roles?tab=permissions" },
          ] as const
        ).map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium",
              tab === item.key
                ? "bg-[var(--issm-brand-dark)] text-white"
                : "text-muted-foreground hover:bg-secondary/50",
            )}
          >
            {item.label}
          </Link>
        ))}
      </div>
      {tab === "permissions" ? (
        <SuperAdminPermissionsWorkspace matrix={matrix} loadError={loadError} />
      ) : (
        <SuperAdminRolesWorkspace roles={roles} loadError={loadError} />
      )}
    </GlobalSuperAdminPageShell>
  );
}
