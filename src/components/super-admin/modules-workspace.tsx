"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { DataTableSearch } from "@/components/data-table";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import { moduleRoleLabel } from "@/lib/super-admin/role-labels";
import type { ModuleCatalogueRow } from "@/server/services/global-admin/governance";

export function SuperAdminModulesWorkspace({
  modules,
  loadError,
}: {
  modules: ModuleCatalogueRow[];
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<ModuleCatalogueRow | null>(null);
  const q = searchParams.get("q") ?? "";

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    next.set("tab", "modules");
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return modules;
    return modules.filter(
      (row) =>
        row.name.toLowerCase().includes(query) ||
        row.code.toLowerCase().includes(query) ||
        row.description.toLowerCase().includes(query),
    );
  }, [modules, q]);

  return (
    <div className="space-y-4">
      {loadError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {loadError}
        </div>
      ) : null}

      <p className="text-sm text-muted-foreground">
        Modules are the major functional areas of ISSM OS that users can be granted access to.
        Managing access stays in Users — this catalogue explains each module.
        <IssmPendingLabel pending={pending} label=" Updating…"></IssmPendingLabel>
      </p>

      <DataTableSearch
        key="modules-search"
        value={q}
        loading={pending}
        placeholder="Search modules…"
        onChange={(value) => updateParams({ q: value })}
      />

      {!loadError && filtered.length === 0 ? (
        <p className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground">
          No modules match the current filters.
        </p>
      ) : null}

      {filtered.length > 0 ? (
        <>
          <div className="hidden min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white min-[1025px]:block">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur">
                <tr className="border-b border-[var(--issm-line)]">
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Module
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Code
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Status
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Users with access
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Module Admins
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr
                    key={row.code}
                    className="border-b border-[var(--issm-line)]/70 align-top last:border-0"
                  >
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{row.name}</p>
                      <p className="text-xs text-muted-foreground">{row.description}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs">{row.code}</td>
                    <td className="px-3 py-2.5">{row.status}</td>
                    <td className="px-3 py-2.5 tabular-nums">{row.accessCount}</td>
                    <td className="px-3 py-2.5 tabular-nums">{row.adminCount}</td>
                    <td className="px-3 py-2.5">
                      <SuperAdminIconActions>
                        <SuperAdminIconAction
                          label="View module details"
                          icon="view"
                          data-action="VIEW_MODULE"
                          onClick={() => setSelected(row)}
                        />
                      </SuperAdminIconActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="min-w-0 space-y-3 min-[1025px]:hidden">
            {filtered.map((row) => (
              <li key={`m-${row.code}`} className="rounded-md border border-[var(--issm-line)] bg-white p-3">
                <p className="font-semibold">{row.name}</p>
                <p className="text-sm text-muted-foreground">{row.description}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {row.accessCount} users · {row.adminCount} module admins
                </p>
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  className="mt-3"
                  onClick={() => setSelected(row)}
                >
                  View
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {selected ? (
        <AcademicsLargeModal
          title={selected.name}
          subtitle={selected.code}
          onClose={() => setSelected(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Button type="button" size="compact" asChild>
                <Link href={`/super-admin/users?module=${selected.code}`}>Manage users</Link>
              </Button>
            </>
          }
        >
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Purpose</span>
              <br />
              {selected.description}
            </p>
            <p>
              <span className="text-muted-foreground">Users with access</span>
              <br />
              {selected.accessCount}
            </p>
            <p>
              <span className="text-muted-foreground">Module Admins</span>
              <br />
              {selected.adminCount}
            </p>
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Supported roles</span>
              <br />
              {selected.supportedRoles.map(moduleRoleLabel).join(", ")}
            </p>
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Scope behaviour</span>
              <br />
              {selected.scopeBehavior}
            </p>
            <p className="sm:col-span-2 text-muted-foreground">
              Assign module access and Module Admins from Users. Operational work stays inside the
              module workspace.
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
