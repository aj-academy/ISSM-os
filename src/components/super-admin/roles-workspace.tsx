"use client";

import { useMemo, useState } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import type { GovernanceRoleRow } from "@/server/services/global-admin/governance";

export function SuperAdminRolesWorkspace({
  roles,
  loadError,
}: {
  roles: GovernanceRoleRow[];
  loadError?: string;
}) {
  const [kindFilter, setKindFilter] = useState<"ALL" | "PLATFORM" | "MODULE" | "ADMISSIONS">("ALL");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<GovernanceRoleRow | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return roles.filter((role) => {
      if (kindFilter !== "ALL" && role.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        role.label.toLowerCase().includes(q) ||
        role.code.toLowerCase().includes(q) ||
        role.purpose.toLowerCase().includes(q)
      );
    });
  }, [kindFilter, query, roles]);

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Search</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Role name or purpose"
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Role type</span>
          <select
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value as typeof kindFilter)}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            <option value="PLATFORM">Platform role</option>
            <option value="MODULE">Module role</option>
            <option value="ADMISSIONS">Admissions membership</option>
          </select>
        </label>
      </div>

      {!loadError && filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No roles match the current filters.</p>
      ) : null}

      {filtered.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Role</th>
                <th className="py-2 pr-3 font-medium">Type</th>
                <th className="py-2 pr-3 font-medium">Module</th>
                <th className="py-2 pr-3 font-medium">Assigned users</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((role) => (
                <tr key={`${role.kind}-${role.code}`} className="border-b border-[var(--issm-line)]/70 align-top">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{role.label}</p>
                    <p className="text-xs text-muted-foreground">{role.purpose}</p>
                  </td>
                  <td className="py-2 pr-3">{role.scopeLabel}</td>
                  <td className="py-2 pr-3">{role.moduleLabel ?? "—"}</td>
                  <td className="py-2 pr-3">
                    {role.assignedUsers === null ? "—" : role.assignedUsers}
                  </td>
                  <td className="py-2 pr-3">{role.statusLabel}</td>
                  <td className="py-2">
                    <SuperAdminIconActions>
                      <SuperAdminIconAction
                        label="View role details"
                        icon="view"
                        data-action="VIEW_ROLE"
                        onClick={() => setSelected(role)}
                      />
                    </SuperAdminIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {selected ? (
        <AcademicsLargeModal
          title={selected.label}
          subtitle={selected.scopeLabel}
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
              {selected.label}
            </p>
            <p>
              <span className="text-muted-foreground">Reference code</span>
              <br />
              <span className="font-mono text-xs">{selected.code}</span>
            </p>
            <p>
              <span className="text-muted-foreground">Type</span>
              <br />
              {selected.scopeLabel}
            </p>
            <p>
              <span className="text-muted-foreground">Module</span>
              <br />
              {selected.moduleLabel ?? "Platform-wide"}
            </p>
            <p>
              <span className="text-muted-foreground">Assigned users</span>
              <br />
              {selected.assignedUsers ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Status</span>
              <br />
              {selected.statusLabel}
            </p>
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Purpose</span>
              <br />
              {selected.purpose}
            </p>
            {selected.kind === "ADMISSIONS" ? (
              <p className="sm:col-span-2 text-muted-foreground">
                Admissions memberships are managed in Admissions Team Access. Super Admin shows them
                for governance visibility only.
              </p>
            ) : null}
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
