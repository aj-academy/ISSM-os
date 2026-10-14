"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { InviteUserWizard } from "@/components/super-admin/invite-user-wizard";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import {
  moduleAccessLabel,
  moduleAdminDisplayLabel,
  moduleRoleLabel,
  platformRoleLabel,
  userStatusLabel,
  DIRECTORY_ROLE_FILTERS,
} from "@/lib/super-admin/role-labels";
import {
  getPlatformUserDetailAction,
  grantModuleAccessAction,
  revokeModuleAccessAction,
  setPlatformUserStatusAction,
} from "@/server/actions/super-admin-platform";
import type { PlatformUserDetail, PlatformUserDirectoryRow } from "@/server/services/global-admin/platform-access";
import type { CampusOption } from "@/lib/campus/view-context";

type Panel = "view" | "access" | "status" | null;

function platformRolesSummary(roles: string[]) {
  if (roles.length === 0) return "—";
  return roles.map(platformRoleLabel).join(", ");
}

function moduleAccessSummary(modules: OsModule[]) {
  if (modules.length === 0) return "None";
  return modules.map(moduleAccessLabel).join(", ");
}

function moduleRolesSummary(row: PlatformUserDirectoryRow) {
  const parts: string[] = [];
  for (const item of row.module_roles) {
    const roleLabel =
      item.role === "MODULE_ADMIN"
        ? moduleAdminDisplayLabel(item.module)
        : moduleRoleLabel(item.role);
    parts.push(`${moduleAccessLabel(item.module)}: ${roleLabel}`);
  }
  for (const role of row.admissions_roles) {
    parts.push(`Admissions: ${moduleRoleLabel(role)}`);
  }
  return parts.length ? parts.join(" · ") : "—";
}

function campusSummary(row: PlatformUserDirectoryRow) {
  if (row.platform_roles.includes("GLOBAL_SUPER_ADMIN") || row.platform_roles.includes("SUPER_ADMIN")) {
    return "All campuses";
  }
  return row.campus_name ?? "Campus Not Assigned";
}

export function SuperAdminUsersWorkspace({
  initialUsers,
  page,
  pageCount,
  total,
  campuses,
  loadError,
}: {
  initialUsers: PlatformUserDirectoryRow[];
  page: number;
  pageCount: number;
  total: number;
  campuses: CampusOption[];
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [panel, setPanel] = useState<Panel>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlatformUserDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<OsModule | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);

  const query = searchParams.get("q") ?? "";
  const statusFilter = searchParams.get("status") ?? "ALL";
  const moduleFilter = searchParams.get("module") ?? "ALL";
  const roleFilter = searchParams.get("role") ?? "ALL";
  const selected = initialUsers.find((row) => row.id === selectedId) ?? null;

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    const qs = next.toString();
    startTransition(() => {
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  function pageHref(target: number) {
    const next = new URLSearchParams(searchParams.toString());
    if (target <= 1) next.delete("page");
    else next.set("page", String(target));
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  function openPanel(next: Panel, userId: string) {
    setSelectedId(userId);
    setPanel(next);
    setError(null);
    setDetail(null);
    setLoadingDetail(true);
    void getPlatformUserDetailAction(userId).then((result) => {
      setLoadingDetail(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setDetail(result.data);
    });
  }

  function closePanel() {
    setPanel(null);
    setSelectedId(null);
    setDetail(null);
    setError(null);
    setConfirmRevoke(null);
  }

  function refresh() {
    router.refresh();
  }

  function runStatus(status: "ACTIVE" | "INACTIVE") {
    if (!selectedId) return;
    startTransition(async () => {
      const result = await setPlatformUserStatusAction({ userId: selectedId, status });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      closePanel();
      refresh();
    });
  }

  function runGrant(module: OsModule) {
    if (!selectedId) return;
    startTransition(async () => {
      const result = await grantModuleAccessAction({ userId: selectedId, module });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const detailResult = await getPlatformUserDetailAction(selectedId);
      if (detailResult.ok) setDetail(detailResult.data);
      refresh();
    });
  }

  function runRevoke(module: OsModule) {
    if (!selectedId) return;
    startTransition(async () => {
      const result = await revokeModuleAccessAction({ userId: selectedId, module });
      setConfirmRevoke(null);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const detailResult = await getPlatformUserDetailAction(selectedId);
      if (detailResult.ok) setDetail(detailResult.data);
      refresh();
    });
  }

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Invite staff securely, then manage module access and Module Admin assignment.
        </p>
        <Button type="button" size="compact" data-action="INVITE_USER" onClick={() => setInviteOpen(true)}>
          Invite user
        </Button>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Search</span>
          <input
            key={query}
            defaultValue={query}
            placeholder="Name or email"
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
            onBlur={(event) => updateParams({ q: event.target.value.trim() })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                updateParams({ q: (event.target as HTMLInputElement).value.trim() });
              }
            }}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Status</span>
          <select
            value={statusFilter}
            onChange={(event) => updateParams({ status: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Module</span>
          <select
            value={moduleFilter}
            onChange={(event) => updateParams({ module: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            {OS_MODULES.map((module) => (
              <option key={module} value={module}>
                {moduleAccessLabel(module)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Role</span>
          <select
            value={roleFilter}
            onChange={(event) => updateParams({ role: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            {DIRECTORY_ROLE_FILTERS.map((code) => (
              <option key={code} value={code}>
                {moduleRoleLabel(code)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!loadError && initialUsers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No users match the current filters.</p>
      ) : null}

      {initialUsers.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Name</th>
                <th className="py-2 pr-3 font-medium">Email</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Platform Role</th>
                <th className="py-2 pr-3 font-medium">Module Access</th>
                <th className="py-2 pr-3 font-medium">Module Roles</th>
                <th className="py-2 pr-3 font-medium">Campus</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialUsers.map((row) => (
                <tr key={row.id} className="border-b border-[var(--issm-line)]/70 align-top">
                  <td className="py-2 pr-3 font-medium">{row.full_name}</td>
                  <td className="py-2 pr-3">{row.email}</td>
                  <td className="py-2 pr-3">{userStatusLabel(row.status)}</td>
                  <td className="py-2 pr-3">{platformRolesSummary(row.platform_roles)}</td>
                  <td className="py-2 pr-3">{moduleAccessSummary(row.module_access)}</td>
                  <td className="py-2 pr-3">{moduleRolesSummary(row)}</td>
                  <td className="py-2 pr-3">{campusSummary(row)}</td>
                  <td className="py-2">
                    <SuperAdminIconActions>
                      <SuperAdminIconAction
                        label="View user"
                        icon="view"
                        data-action="VIEW"
                        onClick={() => openPanel("view", row.id)}
                      />
                      <SuperAdminIconAction
                        label="Manage access"
                        icon="access"
                        data-action="MANAGE_ACCESS"
                        onClick={() => openPanel("access", row.id)}
                      />
                      {row.status === "ACTIVE" ? (
                        <SuperAdminIconAction
                          label="Deactivate user"
                          icon="deactivate"
                          data-action="DEACTIVATE"
                          onClick={() => openPanel("status", row.id)}
                        />
                      ) : (
                        <SuperAdminIconAction
                          label="Activate user"
                          icon="activate"
                          data-action="ACTIVATE"
                          onClick={() => openPanel("status", row.id)}
                        />
                      )}
                    </SuperAdminIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <AcademicPagination
        total={total}
        page={page}
        pageCount={pageCount}
        previousHref={pageHref(page - 1)}
        nextHref={pageHref(page + 1)}
      />

      {panel && selected ? (
        <AcademicsLargeModal
          title={
            panel === "view"
              ? selected.full_name
              : panel === "access"
                ? `Manage access — ${selected.full_name}`
                : `${selected.status === "ACTIVE" ? "Deactivate" : "Activate"} — ${selected.full_name}`
          }
          subtitle={selected.email}
          onClose={closePanel}
          loading={loadingDetail}
          error={error}
          onRetry={() => selectedId && openPanel(panel, selectedId)}
          footer={
            panel === "status" ? (
              <>
                <Button type="button" size="compact" variant="outline" onClick={closePanel} disabled={pending}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="compact"
                  disabled={pending || loadingDetail}
                  className={
                    selected.status === "ACTIVE"
                      ? "bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
                      : undefined
                  }
                  onClick={() => runStatus(selected.status === "ACTIVE" ? "INACTIVE" : "ACTIVE")}
                >
                  {pending
                    ? "Working..."
                    : selected.status === "ACTIVE"
                      ? "Deactivate user"
                      : "Activate user"}
                </Button>
              </>
            ) : (
              <Button type="button" size="compact" variant="outline" onClick={closePanel}>
                Close
              </Button>
            )
          }
        >
          {detail ? (
            <div className="space-y-6 text-sm">
              <section className="space-y-3">
                <h3 className="font-semibold">Profile</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <p>
                    <span className="text-muted-foreground">Name</span>
                    <br />
                    {detail.full_name}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Email</span>
                    <br />
                    {detail.email}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Status</span>
                    <br />
                    {userStatusLabel(detail.status)}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Institution</span>
                    <br />
                    {detail.institution_name ?? "—"}
                  </p>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">Platform</h3>
                <p>
                  <span className="text-muted-foreground">Platform role</span>
                  <br />
                  {platformRolesSummary(detail.platform_roles)}
                </p>
              </section>

              <section className="space-y-3">
                <h3 className="font-semibold">Module access</h3>
                {detail.modules.map((item) => (
                  <div key={item.module} className="rounded-md border border-[var(--issm-line)] px-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">{moduleAccessLabel(item.module)}</p>
                        <p className="text-muted-foreground">
                          Access: {item.access ? "Enabled" : "Not enabled"}
                        </p>
                        {item.roles.includes("MODULE_ADMIN") ? (
                          <p className="mt-1">
                            <span className="inline-flex rounded-md bg-[var(--issm-brand-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--issm-brand-dark)]">
                              {moduleAdminDisplayLabel(item.module as OsModule)}
                            </span>
                          </p>
                        ) : null}
                        <p className="text-muted-foreground">
                          Module admin assignments:{" "}
                          {item.roles.includes("MODULE_ADMIN")
                            ? moduleAdminDisplayLabel(item.module as OsModule)
                            : "—"}
                        </p>
                        <p className="text-muted-foreground">
                          Other roles:{" "}
                          {[
                            ...item.roles.filter((code) => code !== "MODULE_ADMIN"),
                            ...item.admissionsRoles,
                          ].length
                            ? [
                                ...item.roles.filter((code) => code !== "MODULE_ADMIN"),
                                ...item.admissionsRoles,
                              ]
                                .map(moduleRoleLabel)
                                .join(", ")
                            : "—"}
                          {item.module === "ADMISSIONS" && item.admissionsRoles.length > 0
                            ? " (Admissions staff — managed in Admissions)"
                            : ""}
                        </p>
                      </div>
                      {panel === "access" ? (
                        item.access ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="outline"
                            disabled={pending}
                            onClick={() => setConfirmRevoke(item.module)}
                          >
                            Revoke access
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="compact"
                            disabled={pending}
                            onClick={() => runGrant(item.module)}
                          >
                            Grant access
                          </Button>
                        )
                      ) : null}
                    </div>
                  </div>
                ))}
              </section>

              {panel === "view" ? (
                <section className="space-y-2">
                  <h3 className="font-semibold">Recent access changes</h3>
                  {detail.recentAccessActivity.length === 0 ? (
                    <p className="text-muted-foreground">No recent access changes for this user.</p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.recentAccessActivity.map((item) => (
                        <li key={item.id} className="rounded-md border border-[var(--issm-line)] px-3 py-2">
                          <p>{item.summary}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(item.at).toLocaleString()}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ) : null}

              {panel === "status" ? (
                <p className="text-muted-foreground">
                  {selected.status === "ACTIVE"
                    ? "Deactivating blocks protected module access for this account. Module grants and roles are retained and can be restored on reactivation."
                    : "Activating restores sign-in. Existing module grants and roles remain as currently assigned."}
                </p>
              ) : null}
            </div>
          ) : null}
        </AcademicsLargeModal>
      ) : null}

      <InviteUserWizard open={inviteOpen} campuses={campuses} onClose={() => setInviteOpen(false)} />

      {confirmRevoke && selected ? (
        <AcademicConfirmDialog
          title="Revoke module access"
          message={`Revoke ${moduleAccessLabel(confirmRevoke)} access for ${selected.full_name}? This does not delete the user.`}
          confirmLabel="Revoke access"
          destructive
          pending={pending}
          onClose={() => setConfirmRevoke(null)}
          onConfirm={() => runRevoke(confirmRevoke)}
        />
      ) : null}
    </div>
  );
}
