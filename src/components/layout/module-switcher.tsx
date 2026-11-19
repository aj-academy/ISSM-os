import Link from "next/link";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LABEL } from "@/lib/modules/catalog";
import { workspaceForModuleRole } from "@/lib/auth/login-roles";
import { MODULE_DASHBOARD, MODULE_SELECT_PATH } from "@/lib/modules/paths";

export function ModuleSwitcher({
  modules,
  current,
  roleLabel,
}: {
  modules: OsModule[];
  current?: OsModule;
  /** Shell role label — Student uses workspace landings, not module dashboards. */
  roleLabel?: string;
}) {
  const usable = modules.filter((moduleCode) => moduleCode !== current);
  if (usable.length === 0) {
    return null;
  }

  const isStudent = roleLabel === "Student";

  return (
    <nav aria-label="Switch Module" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">{isStudent ? "Module" : "Switch Module"}</span>
      {usable.map((moduleCode) => {
        const href = isStudent
          ? workspaceForModuleRole(moduleCode, "STUDENT")
          : MODULE_DASHBOARD[moduleCode];
        return (
          <Link
            key={moduleCode}
            href={href}
            data-testid={`module-switcher-link-${moduleCode.toLowerCase()}`}
            className="rounded-md border border-border bg-white px-2.5 py-1 font-medium text-[var(--issm-navy)] no-underline transition-colors hover:bg-secondary"
          >
            {MODULE_LABEL[moduleCode]}
          </Link>
        );
      })}
      {isStudent ? (
        <Link
          href={MODULE_SELECT_PATH}
          data-testid="module-switcher-link-all"
          className="rounded-md border border-dashed border-border bg-white px-2 py-1 text-xs font-medium text-[var(--issm-muted)] no-underline transition-colors hover:bg-secondary hover:text-[var(--issm-navy)]"
        >
          All modules
        </Link>
      ) : null}
    </nav>
  );
}
