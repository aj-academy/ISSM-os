"use client";

import { useMemo, useState } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import { matrixRoleLabel } from "@/lib/super-admin/governance-catalog";
import type {
  PermissionMatrixDto,
  PermissionMatrixPermission,
} from "@/server/services/global-admin/governance";

const AREAS = ["Platform", "Academics", "Admissions", "Placements"] as const;

export function SuperAdminPermissionsWorkspace({
  matrix,
  loadError,
}: {
  matrix: PermissionMatrixDto;
  loadError?: string;
}) {
  const [area, setArea] = useState<(typeof AREAS)[number] | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<PermissionMatrixPermission | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return matrix.permissions.filter((row) => {
      if (area !== "ALL" && row.area !== area) return false;
      if (!q) return true;
      return (
        row.label.toLowerCase().includes(q) ||
        row.key.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q)
      );
    });
  }, [area, matrix.permissions, query]);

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

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <p className="text-sm text-muted-foreground">
        Read-only capability catalogue. Enforcement remains role- and module-based in services.
      </p>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Search</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Capability or description"
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Area</span>
          <select
            value={area}
            onChange={(event) => setArea(event.target.value as typeof area)}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            {AREAS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!loadError && filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No permissions available for this filter.</p>
      ) : null}

      {grouped.map((group) => (
        <section key={group.name} className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {group.name}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Capability</th>
                  {matrix.roleColumns.map((role) => (
                    <th key={role.code} className="py-2 pr-2 text-center font-medium">
                      {role.label}
                    </th>
                  ))}
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.key} className="border-b border-[var(--issm-line)]/70 align-middle">
                    <td className="py-2 pr-3">
                      <p className="font-medium">{row.description || row.label}</p>
                      <p className="text-xs text-muted-foreground">{row.key}</p>
                    </td>
                    {matrix.roleColumns.map((role) => {
                      const granted = row.grantedRoleCodes.includes(role.code);
                      return (
                        <td key={role.code} className="py-2 pr-2 text-center">
                          <span
                            className={
                              granted ? "font-medium text-foreground" : "text-muted-foreground"
                            }
                            aria-label={
                              granted
                                ? `${role.label} granted`
                                : `${role.label} not granted`
                            }
                          >
                            {granted ? "Yes" : "—"}
                          </span>
                        </td>
                      );
                    })}
                    <td className="py-2">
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
        </section>
      ))}

      {selected ? (
        <AcademicsLargeModal
          title={selected.description || selected.label}
          subtitle={selected.area}
          onClose={() => setSelected(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setSelected(null)}>
              Close
            </Button>
          }
        >
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <p>
              <span className="text-muted-foreground">Business label</span>
              <br />
              {selected.description || selected.label}
            </p>
            <p>
              <span className="text-muted-foreground">Reference code</span>
              <br />
              <span className="font-mono text-xs">{selected.key}</span>
            </p>
            <p>
              <span className="text-muted-foreground">Area</span>
              <br />
              {selected.area}
            </p>
            <p>
              <span className="text-muted-foreground">Scope</span>
              <br />
              {selected.scope === "GLOBAL" ? "Platform" : "Module"}
            </p>
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Assigned roles</span>
              <br />
              {selected.grantedRoleCodes.length
                ? selected.grantedRoleCodes.map(matrixRoleLabel).join(", ")
                : "No catalogue grants recorded"}
            </p>
            <p className="sm:col-span-2 text-muted-foreground">
              This matrix is informational. Changing grants requires a controlled platform change —
              editing is not available in this release.
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
