import Link from "next/link";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModulesWorkspace } from "@/components/super-admin/modules-workspace";
import { SuperAdminPermissionsWorkspace } from "@/components/super-admin/permissions-workspace";
import { SuperAdminRolesWorkspace } from "@/components/super-admin/roles-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { cn } from "@/lib/utils";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  getPermissionMatrix,
  listGovernanceRoles,
  listModuleCatalogue,
} from "@/server/services/global-admin/governance";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const TABS = [
  { key: "roles", label: "Roles", href: "/super-admin/roles" },
  {
    key: "permissions",
    label: "Permission Matrix",
    href: "/super-admin/roles?tab=permissions",
  },
  { key: "modules", label: "Modules", href: "/super-admin/roles?tab=modules" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function resolveTab(raw: string | undefined): TabKey {
  if (raw === "permissions" || raw === "modules") return raw;
  return "roles";
}

export default async function GlobalSuperAdminRolesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const tab = resolveTab(first(params.tab));

  let roles: Awaited<ReturnType<typeof listGovernanceRoles>> = [];
  let matrix: Awaited<ReturnType<typeof getPermissionMatrix>> = {
    mode: "READ_ONLY",
    roleColumns: [],
    permissions: [],
    notice: "",
  };
  let modules: Awaited<ReturnType<typeof listModuleCatalogue>> = [];
  let loadError: string | undefined;

  try {
    if (tab === "permissions") {
      matrix = await getPermissionMatrix();
    } else if (tab === "modules") {
      modules = await listModuleCatalogue();
    } else {
      roles = await listGovernanceRoles();
    }
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : tab === "permissions"
        ? "Permission matrix could not be loaded."
        : tab === "modules"
          ? "Modules could not be loaded."
          : "Roles could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Roles & Permissions"
      sidebarCurrent="roles"
      description="Understand what each role is for, how broad its access is, which module it belongs to, and which modules users can be granted."
    >
      <div
        className="mb-4 flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1"
        role="tablist"
        aria-label="Roles and permissions sections"
      >
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <Link
              key={item.key}
              href={item.href}
              role="tab"
              aria-selected={active}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                active
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted-foreground hover:bg-secondary/50",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>

      {tab === "permissions" ? (
        <SuperAdminPermissionsWorkspace matrix={matrix} loadError={loadError} />
      ) : tab === "modules" ? (
        <SuperAdminModulesWorkspace modules={modules} loadError={loadError} />
      ) : (
        <SuperAdminRolesWorkspace roles={roles} loadError={loadError} />
      )}
    </GlobalSuperAdminPageShell>
  );
}
