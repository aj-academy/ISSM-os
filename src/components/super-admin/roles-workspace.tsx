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
import { AUTH_SOURCE_LABELS } from "@/lib/super-admin/effective-permissions";
import { ROLE_GROUP_ORDER, type GovernanceRoleGroup } from "@/lib/super-admin/governance-catalog";
import type { GovernanceRoleRow } from "@/server/services/global-admin/governance";

export function SuperAdminRolesWorkspace({
  roles,
  loadError,
}: {
  roles: GovernanceRoleRow[];
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<GovernanceRoleRow | null>(null);

  const q = searchParams.get("q") ?? "";
  const groupFilter = (searchParams.get("group") as GovernanceRoleGroup | "ALL") || "ALL";
  const scopeFilter = searchParams.get("scope") ?? "ALL";

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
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
    return roles.filter((role) => {
      if (groupFilter !== "ALL" && role.group !== groupFilter) return false;
      if (scopeFilter !== "ALL" && role.accessScope !== scopeFilter) return false;
      if (!query) return true;
      return (
        role.label.toLowerCase().includes(query) ||
        role.code.toLowerCase().includes(query) ||
        role.purpose.toLowerCase().includes(query) ||
        (role.moduleLabel ?? "").toLowerCase().includes(query)
      );
    });
  }, [groupFilter, q, roles, scopeFilter]);

  const grouped = useMemo(() => {
    return ROLE_GROUP_ORDER.map((group) => ({
      group,
      rows: filtered.filter((role) => role.group === group),
    })).filter((section) => section.rows.length > 0);
  }, [filtered]);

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
        Role definitions are institution-wide. Individual holders may still be campus-bound. Counts
        are unique people with an active assignment for that role code.
        <IssmPendingLabel pending={pending} label=" Updating…"></IssmPendingLabel>
      </p>

      <DataTableSearch
        key="roles-search"
        value={q}
        loading={pending}
        placeholder="Search role name, code, or purpose…"
        onChange={(value) => updateParams({ q: value })}
      />

      <div className="flex flex-wrap gap-4">
        <TableHeaderFilter
          label="Category"
          value={groupFilter}
          options={ROLE_GROUP_ORDER.map((group) => ({ value: group, label: group }))}
          onChange={(value) => updateParams({ group: value })}
        />
        <TableHeaderFilter
          label="Scope"
          value={scopeFilter}
          options={[
            { value: "FULL", label: "Institution-wide" },
            { value: "CAMPUS", label: "Campus" },
            { value: "ASSIGNED", label: "Assigned" },
            { value: "SELF", label: "Self" },
          ]}
          onChange={(value) => updateParams({ scope: value })}
        />
      </div>

      {!loadError && filtered.length === 0 ? (
        <p
          className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground"
          data-testid="roles-empty-state"
        >
          No roles match the current filters.
        </p>
      ) : null}

      {grouped.map((section) => (
        <section key={section.group} className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {section.group}
          </h3>

          <div className="hidden min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white min-[1025px]:block">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur">
                <tr className="border-b border-[var(--issm-line)]">
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Role
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Code
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Module
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Scope
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Users
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Status
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {section.rows.map((role) => (
                  <tr
                    key={`${role.kind}-${role.code}`}
                    className="border-b border-[var(--issm-line)]/70 align-top last:border-0"
                  >
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{role.label}</p>
                      <p className="text-xs text-muted-foreground">{role.purpose}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs">{role.code}</td>
                    <td className="px-3 py-2.5">{role.moduleLabel ?? "—"}</td>
                    <td className="px-3 py-2.5">{role.scopeLabel}</td>
                    <td className="px-3 py-2.5 tabular-nums">{role.assignedUsers}</td>
                    <td className="px-3 py-2.5">{role.statusLabel}</td>
                    <td className="px-3 py-2.5">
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

          <ul className="min-w-0 space-y-3 min-[1025px]:hidden">
            {section.rows.map((role) => (
              <li
                key={`m-${role.kind}-${role.code}`}
                className="rounded-md border border-[var(--issm-line)] bg-white p-3"
              >
                <p className="font-semibold">{role.label}</p>
                <p className="font-mono text-xs text-muted-foreground">{role.code}</p>
                <p className="mt-1 text-sm text-muted-foreground">{role.purpose}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {role.scopeLabel} · {role.assignedUsers} user
                  {role.assignedUsers === 1 ? "" : "s"}
                </p>
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  className="mt-3"
                  onClick={() => setSelected(role)}
                >
                  View
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {selected ? (
        <AcademicsLargeModal
          title={selected.label}
          subtitle={selected.code}
          onClose={() => setSelected(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setSelected(null)}>
              Close
            </Button>
          }
        >
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Purpose</span>
              <br />
              {selected.purpose}
            </p>
            {selected.catalogueNote ? (
              <p className="sm:col-span-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
                {selected.catalogueNote}
              </p>
            ) : null}
            <p>
              <span className="text-muted-foreground">Module / area</span>
              <br />
              {selected.moduleLabel ?? selected.group}
            </p>
            <p>
              <span className="text-muted-foreground">Scope</span>
              <br />
              {selected.scopeLabel}
            </p>
            <p>
              <span className="text-muted-foreground">Active users</span>
              <br />
              {selected.assignedUsers}
            </p>
            <p>
              <span className="text-muted-foreground">Status</span>
              <br />
              {selected.statusLabel}
            </p>
            {selected.campusDistribution.length > 0 ? (
              <div className="sm:col-span-2">
                <p className="text-muted-foreground">Campus distribution (staff campus grants)</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {selected.campusDistribution.map((item) => (
                    <li
                      key={item.campusId}
                      className="rounded-md border border-[var(--issm-line)] px-2 py-1 text-xs"
                    >
                      {item.campusName}: {item.count}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-muted-foreground">
                  Students may not appear here — their campus comes from the student profile, not
                  staff campus grants.
                </p>
              </div>
            ) : null}
            <div className="sm:col-span-2 rounded-md border border-[var(--issm-line)] px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                System details
              </p>
              <p className="mt-1">
                Authorization source: {AUTH_SOURCE_LABELS[selected.authSource]}
              </p>
              <p className="text-xs text-muted-foreground">
                Kind: {selected.kind}
                {selected.deprecated ? " · Deprecated" : ""}
                {selected.storedOnly ? " · Stored-only catalogue entry" : ""}
              </p>
            </div>
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
