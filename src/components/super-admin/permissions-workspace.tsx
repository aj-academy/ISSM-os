"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { DataTableSearch } from "@/components/data-table";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import {
  PERMISSION_SCOPE_HELP,
  PERMISSION_SCOPE_LABELS,
  type PermissionScopeValue,
} from "@/lib/super-admin/effective-permissions";
import { matrixRoleLabel } from "@/lib/super-admin/governance-catalog";
import type {
  PermissionMatrixDto,
  PermissionMatrixPermission,
} from "@/server/services/global-admin/governance";
import { cn } from "@/lib/utils";

const AREAS = ["Platform", "Academics", "Admissions", "Placements"] as const;

function ScopeCell({ scope, roleLabel }: { scope: PermissionScopeValue; roleLabel: string }) {
  const label = PERMISSION_SCOPE_LABELS[scope];
  return (
    <span
      className={cn(
        "inline-flex min-w-[4.5rem] justify-center rounded px-1.5 py-0.5 text-xs font-medium",
        scope === "NONE"
          ? "text-muted-foreground"
          : scope === "FULL"
            ? "bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]"
            : "bg-secondary/70 text-foreground",
      )}
      title={PERMISSION_SCOPE_HELP[scope]}
      aria-label={`${roleLabel}: ${label}. ${PERMISSION_SCOPE_HELP[scope]}`}
    >
      {label}
    </span>
  );
}

export function SuperAdminPermissionsWorkspace({
  matrix,
  loadError,
}: {
  matrix: PermissionMatrixDto;
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<PermissionMatrixPermission | null>(null);
  const [mobileRole, setMobileRole] = useState(matrix.roleColumns[0]?.code ?? "");

  const q = searchParams.get("q") ?? "";
  const area = (searchParams.get("module") as (typeof AREAS)[number] | "ALL") || "ALL";
  const scopeFilter = searchParams.get("scope") ?? "ALL";

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    next.set("tab", "permissions");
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
    return matrix.permissions.filter((row) => {
      if (area !== "ALL" && row.area !== area) return false;
      if (scopeFilter !== "ALL") {
        const hasScope = row.cells.some(
          (cell) => cell.scope === scopeFilter && cell.scope !== "NONE",
        );
        if (!hasScope) return false;
      }
      if (!query) return true;
      return (
        row.label.toLowerCase().includes(query) ||
        row.key.toLowerCase().includes(query) ||
        row.description.toLowerCase().includes(query)
      );
    });
  }, [area, matrix.permissions, q, scopeFilter]);

  const grouped = useMemo(() => {
    const map = new Map<(typeof AREAS)[number], PermissionMatrixPermission[]>();
    for (const item of filtered) {
      const list = map.get(item.area) ?? [];
      list.push(item);
      map.set(item.area, list);
    }
    return AREAS.map((name) => ({ name, rows: map.get(name) ?? [] })).filter(
      (group) => group.rows.length > 0,
    );
  }, [filtered]);

  const activeMobileRole =
    matrix.roleColumns.find((role) => role.code === mobileRole) ?? matrix.roleColumns[0];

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

      <div className="rounded-md border border-[var(--issm-line)] bg-secondary/30 px-3 py-2 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Read-only Permission Matrix</p>
        <p>{matrix.notice || "System-enforced permissions — editing is not available."}</p>
        <p className="mt-1 text-xs">
          Scope meanings: Full = institution/platform · Campus = assigned campus · Assigned =
          programme/section/faculty assignment · Self = own records · None = no access
          <IssmPendingLabel pending={pending} label=" · Updating…"></IssmPendingLabel>
        </p>
      </div>

      <DataTableSearch
        key="permissions-search"
        value={q}
        loading={pending}
        placeholder="Search capability…"
        onChange={(value) => updateParams({ q: value })}
      />

      <div className="flex flex-wrap gap-4">
        <TableHeaderFilter
          label="Module"
          value={area}
          options={AREAS.map((name) => ({ value: name, label: name }))}
          onChange={(value) => updateParams({ module: value })}
        />
        <TableHeaderFilter
          label="Scope"
          value={scopeFilter}
          options={[
            { value: "FULL", label: "Full" },
            { value: "CAMPUS", label: "Campus" },
            { value: "ASSIGNED", label: "Assigned" },
            { value: "SELF", label: "Self" },
            { value: "VIEW_ONLY", label: "View only" },
          ]}
          onChange={(value) => updateParams({ scope: value })}
        />
      </div>

      {!loadError && filtered.length === 0 ? (
        <p className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground">
          No permissions match the current filters.
        </p>
      ) : null}

      {grouped.map((group) => (
        <section key={group.name} className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {group.name}
          </h3>

          <div className="hidden min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white min-[1025px]:block">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur">
                <tr className="border-b border-[var(--issm-line)]">
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Capability
                  </th>
                  {matrix.roleColumns.map((role) => (
                    <th
                      key={role.code}
                      className="px-2 py-2.5 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      {role.label}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr
                    key={row.key}
                    className="border-b border-[var(--issm-line)]/70 align-middle last:border-0"
                  >
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{row.label}</p>
                      <p className="text-xs text-muted-foreground">{row.description}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                        {row.authSourceLabel}
                      </p>
                    </td>
                    {row.cells.map((cell) => {
                      const roleLabel =
                        matrix.roleColumns.find((role) => role.code === cell.roleCode)?.label ??
                        cell.roleCode;
                      return (
                        <td key={cell.roleCode} className="px-2 py-2.5 text-center">
                          <ScopeCell scope={cell.scope} roleLabel={roleLabel} />
                        </td>
                      );
                    })}
                    <td className="px-3 py-2.5">
                      <SuperAdminIconActions>
                        <SuperAdminIconAction
                          label="View permission details"
                          icon="view"
                          data-action="VIEW_PERMISSION"
                          onClick={() => setSelected(row)}
                        />
                      </SuperAdminIconActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="min-w-0 space-y-3 min-[1025px]:hidden">
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Role column</span>
              <select
                value={activeMobileRole?.code ?? ""}
                onChange={(event) => setMobileRole(event.target.value)}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
              >
                {matrix.roleColumns.map((role) => (
                  <option key={role.code} value={role.code}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>
            <ul className="space-y-3">
              {group.rows.map((row) => {
                const cell = row.cells.find((item) => item.roleCode === activeMobileRole?.code);
                return (
                  <li
                    key={`m-${row.key}`}
                    className="rounded-md border border-[var(--issm-line)] bg-white p-3"
                  >
                    <p className="font-semibold">{row.label}</p>
                    <p className="text-sm text-muted-foreground">{row.description}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <ScopeCell
                        scope={cell?.scope ?? "NONE"}
                        roleLabel={activeMobileRole?.label ?? "Role"}
                      />
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        onClick={() => setSelected(row)}
                      >
                        Details
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      ))}

      {selected ? (
        <AcademicsLargeModal
          title={selected.label}
          subtitle={selected.area}
          onClose={() => setSelected(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setSelected(null)}>
              Close
            </Button>
          }
        >
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Description</span>
              <br />
              {selected.description}
            </p>
            <p>
              <span className="text-muted-foreground">Authorization source</span>
              <br />
              {selected.authSourceLabel}
            </p>
            <p>
              <span className="text-muted-foreground">Area</span>
              <br />
              {selected.area}
            </p>
            <div className="sm:col-span-2">
              <p className="text-muted-foreground">Effective access by role</p>
              <ul className="mt-2 space-y-1">
                {selected.cells.map((cell) => (
                  <li key={cell.roleCode} className="flex items-center justify-between gap-2">
                    <span>{matrixRoleLabel(cell.roleCode)}</span>
                    <ScopeCell scope={cell.scope} roleLabel={matrixRoleLabel(cell.roleCode)} />
                  </li>
                ))}
              </ul>
            </div>
            <p className="sm:col-span-2 text-muted-foreground">
              This matrix is informational. Changing grants requires a controlled platform change —
              editing is not available in this release.
            </p>
            <p className="sm:col-span-2 font-mono text-xs text-muted-foreground">{selected.key}</p>
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
