"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { InviteUserWizard } from "@/components/super-admin/invite-user-wizard";
import { SuperAdminModuleAdminsWorkspace } from "@/components/super-admin/module-admins-workspace";
import { TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import {
  USER_DIRECTORY_CATEGORIES,
  USER_DIRECTORY_CATEGORY_LABELS,
  type UserDirectoryCategory,
} from "@/lib/super-admin/user-categories";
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
import type {
  ModuleAdminRow,
  PlatformUserDetail,
  PlatformUserDirectoryRow,
  UserDirectoryCategoryCount,
} from "@/server/services/global-admin/platform-access";
import type { CampusOption } from "@/lib/campus/view-context";
import { cn } from "@/lib/utils";

type Panel = "view" | "access" | "status" | null;

function roleBadges(row: PlatformUserDirectoryRow): string[] {
  const badges: string[] = [];
  for (const code of row.platform_roles) {
    const label = platformRoleLabel(code);
    if (!badges.includes(label)) badges.push(label);
  }
  for (const item of row.module_roles) {
    const label =
      item.role === "MODULE_ADMIN"
        ? moduleAdminDisplayLabel(item.module)
        : moduleRoleLabel(item.role);
    if (!badges.includes(label)) badges.push(label);
  }
  for (const code of row.admissions_roles) {
    // Exact stored code for catalogue gaps such as FINANCE_OFFICER.
    const label = moduleRoleLabel(code);
    if (!badges.includes(label)) badges.push(label);
  }
  return badges.slice(0, 3);
}

function moduleAccessSummary(modules: OsModule[]) {
  if (modules.length === 0) return "None";
  return modules.map(moduleAccessLabel).join(", ");
}

function campusSummary(row: PlatformUserDirectoryRow) {
  if (row.platform_roles.includes("GLOBAL_SUPER_ADMIN") || row.platform_roles.includes("SUPER_ADMIN")) {
    return "All campuses";
  }
  return row.campus_name ?? "Campus Not Assigned";
}

function formatCreated(value: string | null) {
  if (!value) return "—";
  return formatInstantInTimeZone(value, null);
}

export function SuperAdminUsersWorkspace({
  category,
  categoryCounts,
  initialUsers,
  page,
  pageCount,
  total,
  campuses,
  moduleAdmins,
  assignUsers,
  loadError,
}: {
  category: UserDirectoryCategory;
  categoryCounts: UserDirectoryCategoryCount;
  initialUsers: PlatformUserDirectoryRow[];
  page: number;
  pageCount: number;
  total: number;
  campuses: CampusOption[];
  moduleAdmins: ModuleAdminRow[];
  assignUsers: PlatformUserDirectoryRow[];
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
  const campusFilter = searchParams.get("campus") ?? "ALL";
  const selected = initialUsers.find((row) => row.id === selectedId) ?? null;

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL" || (key === "category" && value === "all")) next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    const qs = next.toString();
    const href = qs ? `${pathname}?${qs}` : pathname;
    startTransition(() => {
      // push keeps back/forward predictable for category and filter changes
      router.push(href);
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

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 w-full flex-1 sm:min-w-[16rem]">
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">Search people</span>
            <input
              key={query}
              defaultValue={query}
              placeholder="Name, email, or mobile"
              aria-label="Search people"
              className="h-10 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm shadow-sm"
              onBlur={(event) => updateParams({ q: event.target.value.trim() })}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  updateParams({ q: (event.target as HTMLInputElement).value.trim() });
                }
              }}
            />
          </label>
        </div>
        <Button type="button" size="compact" data-action="INVITE_USER" onClick={() => setInviteOpen(true)}>
          Invite user
        </Button>
      </div>

      <div
        className="flex min-w-0 max-w-full gap-1 overflow-x-auto pb-1 max-[1024px]:[contain:inline-size]"
        role="tablist"
        aria-label="User categories"
      >
        {USER_DIRECTORY_CATEGORIES.map((key) => {
          const active = category === key;
          const count = categoryCounts[key] ?? 0;
          const next = new URLSearchParams(searchParams.toString());
          if (key === "all") next.delete("category");
          else next.set("category", key);
          next.delete("page");
          const qs = next.toString();
          const href = qs ? `${pathname}?${qs}` : pathname;
          return (
            <Link
              key={key}
              href={href}
              scroll={false}
              role="tab"
              aria-selected={active}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-[var(--issm-brand-dark)] bg-[var(--issm-brand-dark)] text-white"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-ink)] hover:bg-secondary/40",
              )}
            >
              {USER_DIRECTORY_CATEGORY_LABELS[key]}
              <span className={cn("ml-1.5 tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                {count}
              </span>
            </Link>
          );
        })}
      </div>

      {category === "module-admins" ? (
        <SuperAdminModuleAdminsWorkspace
          admins={moduleAdmins}
          users={assignUsers}
          campuses={campuses}
          loadError={loadError}
        />
      ) : (
        <>
          {!loadError && initialUsers.length === 0 ? (
            <p className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground">
              No users match the current filters.
            </p>
          ) : null}

          {initialUsers.length > 0 ? (
            <div className="hidden min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white min-[1025px]:block">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur">
                  <tr className="border-b border-[var(--issm-line)]">
                    <th className="px-3 py-2.5 font-medium text-muted-foreground">Name</th>
                    <th className="px-3 py-2.5 font-medium text-muted-foreground">Email</th>
                    <th className="px-3 py-2.5 font-medium text-muted-foreground">Mobile</th>
                    <th className="px-3 py-2.5 font-medium">
                      <TableHeaderFilter
                        label="Role"
                        value={roleFilter}
                        options={DIRECTORY_ROLE_FILTERS.map((code) => ({
                          value: code,
                          label: moduleRoleLabel(code),
                        }))}
                        onChange={(value) => updateParams({ role: value })}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-medium">
                      <TableHeaderFilter
                        label="Module"
                        value={moduleFilter}
                        options={OS_MODULES.map((module) => ({
                          value: module,
                          label: moduleAccessLabel(module),
                        }))}
                        onChange={(value) => updateParams({ module: value })}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-medium">
                      <TableHeaderFilter
                        label="Campus"
                        value={campusFilter}
                        options={campuses.map((campus) => ({
                          value: campus.id,
                          label: campus.name,
                        }))}
                        onChange={(value) => updateParams({ campus: value })}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-medium">
                      <TableHeaderFilter
                        label="Status"
                        value={statusFilter}
                        options={[
                          { value: "ACTIVE", label: "Active" },
                          { value: "INACTIVE", label: "Inactive" },
                          { value: "SUSPENDED", label: "Suspended" },
                        ]}
                        onChange={(value) => updateParams({ status: value })}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {initialUsers.map((row) => {
                    const badges = roleBadges(row);
                    return (
                      <tr key={row.id} className="border-b border-[var(--issm-line)]/70 align-top last:border-0">
                        <td className="px-3 py-2.5 font-medium text-[var(--issm-ink)]">{row.full_name}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{row.email}</td>
                        <td className="px-3 py-2.5">{row.phone?.trim() || "—"}</td>
                        <td className="px-3 py-2.5">
                          {badges.length === 0 ? (
                            "—"
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {badges.map((badge) => (
                                <span
                                  key={badge}
                                  className="inline-flex rounded-md bg-secondary/70 px-1.5 py-0.5 text-[11px] font-medium"
                                >
                                  {badge}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">{moduleAccessSummary(row.module_access)}</td>
                        <td className="px-3 py-2.5">{campusSummary(row)}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              row.status === "ACTIVE"
                                ? "bg-emerald-50 text-emerald-800"
                                : row.status === "SUSPENDED"
                                  ? "bg-amber-50 text-amber-900"
                                  : "bg-slate-100 text-slate-700",
                            )}
                          >
                            {userStatusLabel(row.status)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* Mobile cards when the table is horizontally constrained */}
          {initialUsers.length > 0 ? (
            <ul className="min-w-0 space-y-3 min-[1025px]:hidden">
              {initialUsers.map((row) => (
                <li key={`m-${row.id}`} className="rounded-md border border-[var(--issm-line)] bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{row.full_name}</p>
                      <p className="text-sm text-muted-foreground">{row.email}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {moduleAccessSummary(row.module_access)} · {campusSummary(row)}
                      </p>
                    </div>
                    <span className="text-xs font-semibold">{userStatusLabel(row.status)}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" size="compact" variant="outline" className="h-11" onClick={() => openPanel("view", row.id)}>
                      View
                    </Button>
                    <Button type="button" size="compact" variant="outline" className="h-11" onClick={() => openPanel("access", row.id)}>
                      Access
                    </Button>
                    <Button type="button" size="compact" variant="outline" className="h-11" onClick={() => openPanel("status", row.id)}>
                      {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <AcademicPagination
            total={total}
            page={page}
            pageCount={pageCount}
            previousHref={pageHref(page - 1)}
            nextHref={pageHref(page + 1)}
          />
        </>
      )}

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
                <h3 className="font-semibold">Identity</h3>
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
                    <span className="text-muted-foreground">Mobile</span>
                    <br />
                    {detail.phone?.trim() || "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Account status</span>
                    <br />
                    {userStatusLabel(detail.status)}
                  </p>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">Role</h3>
                <p>
                  <span className="text-muted-foreground">Platform</span>
                  <br />
                  {detail.platform_roles.length
                    ? detail.platform_roles.map(platformRoleLabel).join(", ")
                    : "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Module / admissions memberships</span>
                  <br />
                  {roleBadges(detail).join(" · ") || "—"}
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold">Campus</h3>
                <p>{campusSummary(detail)}</p>
                <p className="text-xs text-muted-foreground">
                  Operational campus follows the selector and campus access grants. Global Super Admin
                  is institution-wide.
                </p>
              </section>

              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">Module access</h3>
                  {panel === "view" ? (
                    <Button type="button" size="compact" variant="outline" onClick={() => setPanel("access")}>
                      Manage access
                    </Button>
                  ) : null}
                </div>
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
                            <span className="ml-2 text-xs text-muted-foreground">Campus-bound admin</span>
                          </p>
                        ) : null}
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
                  <h3 className="font-semibold">Activity</h3>
                  {detail.recentAccessActivity.length === 0 ? (
                    <p className="text-muted-foreground">No recent access changes for this user.</p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.recentAccessActivity.map((item) => (
                        <li key={item.id} className="rounded-md border border-[var(--issm-line)] px-3 py-2">
                          <p>{item.summary}</p>
                          <p className="text-xs text-muted-foreground">{formatCreated(item.at)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ) : null}

              {panel === "view" ? (
                <section className="space-y-2">
                  <h3 className="font-semibold">System</h3>
                  <p>
                    <span className="text-muted-foreground">Created</span>
                    <br />
                    {formatCreated(detail.created_at)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Last activity is omitted — <code>users.last_login_at</code> is not reliably written by
                    the current auth audit path.
                  </p>
                </section>
              ) : null}

              {panel === "status" ? (
                <p className="text-muted-foreground">
                  {selected.status === "ACTIVE"
                    ? "Deactivating blocks protected module access for this account. Module grants and roles are retained and can be restored on reactivation."
                    : "Activating restores sign-in. Existing module grants and roles remain as currently assigned."}
                </p>
              ) : null}

              {panel === "view" ? (
                <p className="text-xs text-muted-foreground">
                  Need Module Admin tools?{" "}
                  <Link
                    href="/super-admin/users?category=module-admins"
                    className="font-medium text-[var(--issm-brand-dark)] hover:underline"
                  >
                    Open Module Admins
                  </Link>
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
