import Link from "next/link";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LABEL } from "@/lib/modules/catalog";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";

export function ModuleSwitcher({
  modules,
  current,
}: {
  modules: OsModule[];
  current?: OsModule;
}) {
  const usable = modules.filter((moduleCode) => moduleCode !== current);
  if (usable.length === 0) {
    return null;
  }

  return (
    <nav aria-label="Switch Module" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Switch Module</span>
      {usable.map((moduleCode) => (
        <Link
          key={moduleCode}
          href={MODULE_DASHBOARD[moduleCode]}
          className="rounded-md border border-border px-2 py-1 hover:bg-secondary"
        >
          {MODULE_LABEL[moduleCode]}
        </Link>
      ))}
    </nav>
  );
}
