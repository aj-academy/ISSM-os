"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { planMutationToast } from "@/lib/feedback/mutation-toast";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { InviteUserWizard } from "@/components/super-admin/invite-user-wizard";
import { Button } from "@/components/ui/button";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import {
  applyUsersDirectoryQueryToSearchParams,
  canonicalUsersDirectoryQuery,
} from "@/lib/super-admin/users-directory-page";
import { readTablePageSizePreference } from "@/lib/ui/table-preferences";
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
  clearAllSoftDeskCaches,
} from "@/lib/academics/soft-desk-page-cache";
import { resolveUserCampusEditPolicy } from "@/lib/super-admin/campus-membership-policy";
import {
  getPlatformUserDetailAction,
  grantModuleAccessAction,
  revokeModuleAccessAction,
  resendPlatformUserInvitationAction,
  setPlatformUserStatusAction,
  syncUserCampusMembershipsAction,
} from "@/server/actions/super-admin-platform";
import type { PlatformUserDetail, PlatformUserDirectoryRow } from "@/server/services/global-admin/platform-access";
import type { CampusOption } from "@/lib/campus/view-context";

const USERS_ACCESS_TABLE_ID = "users-access-table";

type Panel = "view" | "edit" | "access" | "status" | null;

function platformRolesSummary(roles: string[]) {
  if (roles.length === 0) return "";
  return roles.map(platformRoleLabel).join(", ");
}

function moduleAccessSummary(modules: OsModule[]) {
  if (modules.length === 0) return "";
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
  return parts.length ? parts.join(" · ") : "";
}

function campusSummary(row: PlatformUserDirectoryRow) {
  if (row.platform_roles.includes("GLOBAL_SUPER_ADMIN") || row.platform_roles.includes("SUPER_ADMIN")) {
    return "All campuses";
  }
  return row.campus_name?.trim() || "Campus Not Assigned";
}

export function SuperAdminUsersWorkspace({
  users,
  total,
  page,
  pageSize,
  search,
  sort,
  campuses,
  loadError,
}: {
  users: PlatformUserDirectoryRow[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  sort: IssmDataTableSortState;
  campuses: CampusOption[];
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const [panel, setPanel] = useState<Panel>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<PlatformUserDirectoryRow | null>(null);
  const [detail, setDetail] = useState<PlatformUserDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<OsModule | null>(null);
  const [editCampusIds, setEditCampusIds] = useState<string[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [queryDraft, setQueryDraft] = useState<{ qs: string; base: string } | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitParamsRef = useRef<
    ((patch: Parameters<typeof applyUsersDirectoryQueryToSearchParams>[1]) => void) | null
  >(null);

  const serverCanonical = canonicalUsersDirectoryQuery(searchParams);
  const draftCanonical =
    queryDraft == null ? null : canonicalUsersDirectoryQuery(new URLSearchParams(queryDraft.qs));
  const draftBaseCanonical =
    queryDraft == null ? null : canonicalUsersDirectoryQuery(new URLSearchParams(queryDraft.base));
  const navPending =
    queryDraft != null && draftBaseCanonical === serverCanonical && draftCanonical !== serverCanonical;
  const activeParams = useMemo(() => {
    if (!navPending || queryDraft == null) return searchParams;
    return new URLSearchParams(queryDraft.qs);
  }, [navPending, queryDraft, searchParams]);

  const statusFilter = activeParams.get("status") ?? "ALL";
  const moduleFilter = activeParams.get("module") ?? "ALL";
  const roleFilter = activeParams.get("role") ?? "ALL";
  const campusFilter = activeParams.get("campus") ?? "ALL";
  const hasActiveFilters =
    statusFilter !== "ALL" ||
    moduleFilter !== "ALL" ||
    roleFilter !== "ALL" ||
    campusFilter !== "ALL" ||
    Boolean(search.trim());
  const pageRow = users.find((row) => row.id === selectedId) ?? null;
  const selected = pageRow ?? (selectedRow?.id === selectedId ? selectedRow : null);
  const editPolicy = selected ? resolveUserCampusEditPolicy(detail ?? selected) : null;

  const columns = useMemo<IssmDataTableColumn<PlatformUserDirectoryRow>[]>(
    () => [
      {
        key: "full_name",
        label: "Name",
        getValue: (row) => row.full_name,
      },
      {
        key: "email",
        label: "Email",
        getValue: (row) => row.email,
      },
      {
        key: "status",
        label: "Status",
        getValue: (row) => userStatusLabel(row.status),
      },
      {
        key: "platform_roles",
        label: "Platform Role",
        sortable: false,
        getValue: (row) => platformRolesSummary(row.platform_roles),
      },
      {
        key: "module_access",
        label: "Module Access",
        sortable: false,
        getValue: (row) => moduleAccessSummary(row.module_access),
      },
      {
        key: "module_roles",
        label: "Module Roles",
        sortable: false,
        getValue: (row) => moduleRolesSummary(row),
      },
      {
        key: "campus",
        label: "Campus",
        sortable: false,
        getValue: (row) => campusSummary(row),
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
      },
    ],
    [],
  );

  function commitParams(
    patch: Parameters<typeof applyUsersDirectoryQueryToSearchParams>[1],
    base?: URLSearchParams,
  ) {
    commitParamsRef.current = commitParams;
    const next = applyUsersDirectoryQueryToSearchParams(base ?? activeParams, patch);
    const qs = next.toString();
    setQueryDraft({ qs, base: searchParams.toString() });
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function updateParams(patch: Record<string, string>) {
    commitParams({
      status: patch.status,
      module: patch.module,
      role: patch.role,
      campus: patch.campus,
      resetPage: true,
    });
  }

  function clearFilters() {
    commitParams({
      status: "ALL",
      module: "ALL",
      role: "ALL",
      campus: "ALL",
      dataClass: "ALL",
      search: "",
      resetPage: true,
    });
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("pageSize")) return;
    const stored = readTablePageSizePreference(USERS_ACCESS_TABLE_ID, pageSize);
    if (stored === pageSize) return;
    const next = applyUsersDirectoryQueryToSearchParams(params, {
      page: 1,
      pageSize: stored,
      search,
      sort: sort ?? null,
    });
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    // Saved page size is a browser preference. Shared links that already set pageSize win.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    commitParamsRef.current = commitParams;
    const run = () =>
      commitParamsRef.current?.({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        sort: query.sort,
      });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  function openPanel(next: Panel, userId: string) {
    const targetRow = users.find((row) => row.id === userId) ?? null;
    setSelectedId(userId);
    setSelectedRow(targetRow);
    setEditCampusIds(
      targetRow?.campus_ids?.length
        ? targetRow.campus_ids
        : targetRow?.campus_id
          ? [targetRow.campus_id]
          : [],
    );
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
      setEditCampusIds(
        result.data.campus_ids?.length
          ? result.data.campus_ids
          : result.data.campus_id
            ? [result.data.campus_id]
            : [],
      );
    });
  }

  function closePanel() {
    setPanel(null);
    setSelectedId(null);
    setSelectedRow(null);
    setDetail(null);
    setEditCampusIds([]);
    setError(null);
    setConfirmRevoke(null);
  }

  function refresh() {
    router.refresh();
  }

  function publishResult(
    result: { ok: boolean; message?: string | null } | null,
    success: string,
  ) {
    const notice = planMutationToast(result, { success });
    toast[notice.tone](notice.message);
    if (!result?.ok) setError(result?.message ?? notice.message);
    return Boolean(result?.ok);
  }

  async function resendInvitation(userId: string) {
    if (resendingId) return;
    const accepted = await confirm({ action: "UPDATE" });
    if (!accepted) return;
    setResendingId(userId);
    try {
      const result = await resendPlatformUserInvitationAction(userId);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.data.message);
      refresh();
    } catch {
      toast.error("Unable to resend the account setup email. Please try again.");
    } finally {
      setResendingId(null);
    }
  }

  function runStatus(status: "ACTIVE" | "INACTIVE") {
    if (!selectedId) return;
    startTransition(async () => {
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await setPlatformUserStatusAction({ userId: selectedId, status });
      } catch {
        result = null;
      }
      if (!publishResult(result, "Changes saved successfully.")) return;
      closePanel();
      refresh();
    });
  }

  async function runGrant(module: OsModule) {
    if (!selectedId) return;
    const accepted = await confirm({ action: "UPDATE" });
    if (!accepted) return;
    startTransition(async () => {
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await grantModuleAccessAction({ userId: selectedId, module });
      } catch {
        result = null;
      }
      if (!publishResult(result, "Changes saved successfully.")) return;
      clearAllSoftDeskCaches();
      const detailResult = await getPlatformUserDetailAction(selectedId);
      if (detailResult.ok) setDetail(detailResult.data);
      refresh();
    });
  }

  function runRevoke(module: OsModule) {
    if (!selectedId) return;
    startTransition(async () => {
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await revokeModuleAccessAction({ userId: selectedId, module });
      } catch {
        result = null;
      }
      setConfirmRevoke(null);
      if (!publishResult(result, "Changes saved successfully.")) return;
      clearAllSoftDeskCaches();
      const detailResult = await getPlatformUserDetailAction(selectedId);
      if (detailResult.ok) setDetail(detailResult.data);
      refresh();
    });
  }

  async function saveCampuses() {
    if (!selectedId || !editPolicy?.editable || editCampusIds.length === 0) return;
    const accepted = await confirm({ action: "UPDATE" });
    if (!accepted) return;
    startTransition(async () => {
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await syncUserCampusMembershipsAction({
          userId: selectedId,
          campusIds: editPolicy.mode === "multi" ? editCampusIds : editCampusIds.slice(0, 1),
          module: editPolicy.module,
        });
      } catch {
        result = null;
      }
      if (!publishResult(result, "Campus memberships updated.")) return;
      clearAllSoftDeskCaches();
      closePanel();
      refresh();
    });
  }

  return (
    <div className="issm-users-directory" data-issm-users-directory="users">
      {loadError ? <p className="shrink-0 text-sm text-destructive">{loadError}</p> : null}

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
        {hasActiveFilters ? (
          <Button
            type="button"
            size="compact"
            variant="outline"
            className="rounded-[2px]"
            onClick={clearFilters}
          >
            Clear Filters
          </Button>
        ) : null}
        <Button
          type="button"
          size="compact"
          data-action="INVITE_USER"
          className="rounded-[2px]"
          onClick={() => setInviteOpen(true)}
        >
          Invite user
        </Button>
      </div>

      <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-12">
        <label className="text-sm md:col-span-3">
          <span className="mb-1 block text-muted-foreground">Status</span>
          <select
            value={statusFilter}
            onChange={(event) => updateParams({ status: event.target.value })}
            className="h-9 w-full rounded-[2px] border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </label>
        <label className="text-sm md:col-span-3">
          <span className="mb-1 block text-muted-foreground">Module</span>
          <select
            value={moduleFilter}
            onChange={(event) => updateParams({ module: event.target.value })}
            className="h-9 w-full rounded-[2px] border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            {OS_MODULES.map((module) => (
              <option key={module} value={module}>
                {moduleAccessLabel(module)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm md:col-span-3">
          <span className="mb-1 block text-muted-foreground">Role</span>
          <select
            value={roleFilter}
            onChange={(event) => updateParams({ role: event.target.value })}
            className="h-9 w-full rounded-[2px] border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            {DIRECTORY_ROLE_FILTERS.map((code) => (
              <option key={code} value={code}>
                {moduleRoleLabel(code)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm md:col-span-3">
          <span className="mb-1 block text-muted-foreground">Campus</span>
          <select
            value={campusFilter}
            onChange={(event) => updateParams({ campus: event.target.value })}
            className="h-9 w-full rounded-[2px] border border-[var(--issm-line)] bg-white px-3 text-sm"
            aria-label="Campus"
          >
            <option value="ALL">All</option>
            {campuses.map((campus) => (
              <option key={campus.id} value={campus.id}>
                {campus.name}
              </option>
            ))}
            {campuses.length >= 2 ? <option value="BOTH">Both Campuses</option> : null}
            <option value="NONE">No Campus Assigned</option>
          </select>
        </label>
      </div>

      {!loadError ? (
        <IssmDataTable
          mode="server"
          tableId={USERS_ACCESS_TABLE_ID}
          rows={users}
          columns={columns}
          getRowKey={(row) => row.id}
          defaultPageSize={DEFAULT_PAGE_SIZE}
          serverTotal={total}
          serverPage={page}
          serverPageSize={pageSize}
          serverSearch={search}
          serverSort={sort}
          onServerQueryChange={onServerQueryChange}
          loading={navPending}
          emptyMessage={
            search ? "No users match the current search." : "No users match the current filters."
          }
          renderRow={(row) => (
            <>
              <td className="px-3 py-2.5 font-medium text-[var(--issm-ink)]">{row.full_name}</td>
              <td className="px-3 py-2.5 text-[var(--issm-ink)]">{row.email}</td>
              <td className="px-3 py-2.5 text-[var(--issm-ink)]">
                <div>{userStatusLabel(row.status)}</div>
                {row.invitation_status_label ? (
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {row.invitation_status_label}
                  </div>
                ) : null}
              </td>
              <td className="px-3 py-2.5 text-[var(--issm-ink)]">
                {platformRolesSummary(row.platform_roles)}
              </td>
              <td className="px-3 py-2.5 text-[var(--issm-ink)]">
                {moduleAccessSummary(row.module_access)}
              </td>
              <td className="px-3 py-2.5 text-[var(--issm-ink)]">{moduleRolesSummary(row)}</td>
              <td className="px-3 py-2.5 text-[var(--issm-ink)]">{campusSummary(row)}</td>
              <td className="px-3 py-2.5">
                <SuperAdminIconActions>
                  <SuperAdminIconAction
                    label="View user"
                    icon="view"
                    data-action="VIEW"
                    onClick={() => openPanel("view", row.id)}
                  />
                  {resolveUserCampusEditPolicy(row).editable ? (
                    <SuperAdminIconAction
                      label="Edit user"
                      icon="edit"
                      data-action="EDIT"
                      onClick={() => openPanel("edit", row.id)}
                    />
                  ) : null}
                  {row.status === "ACTIVE" &&
                    (row.invitation_status === "INVITATION_FAILED" ||
                     row.invitation_status === "INVITATION_NOT_SENT" ||
                     row.invitation_status === "INVITATION_PENDING") ? (
                    <SuperAdminIconAction
                      label="Resend invitation"
                      icon="resend"
                      data-action="RESEND_INVITATION"
                      disabled={Boolean(resendingId)}
                      onClick={() => void resendInvitation(row.id)}
                    />
                  ) : null}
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
            </>
          )}
        />
      ) : null}

      {panel && selected ? (
        <AcademicsLargeModal
          title={
            panel === "view"
              ? selected.full_name
              : panel === "edit"
                ? `Edit user — ${selected.full_name}`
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
            ) : panel === "edit" ? (
              <>
                <Button type="button" size="compact" variant="outline" onClick={closePanel} disabled={pending}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="compact"
                  disabled={
                    pending ||
                    loadingDetail ||
                    !editPolicy?.editable ||
                    editCampusIds.length === 0
                  }
                  onClick={() => void saveCampuses()}
                >
                  {pending ? "Saving..." : "Save campuses"}
                </Button>
              </>
            ) : (
              <Button type="button" size="compact" variant="outline" onClick={closePanel}>
                Close
              </Button>
            )
          }
        >
          {panel === "edit" && detail && editPolicy ? (
            <div className="space-y-5 text-sm">
              <section className="space-y-2 rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface-muted,white)] p-3">
                <h3 className="font-semibold">Identity &amp; Roles (preserved)</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <p>
                    <span className="text-muted-foreground">Name:</span> {detail.full_name}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Email:</span> {detail.email}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Platform Role:</span>{" "}
                    {platformRolesSummary(detail.platform_roles) || "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Module Access:</span>{" "}
                    {moduleAccessSummary(detail.module_access) || "—"}
                  </p>
                  <p className="sm:col-span-2">
                    <span className="text-muted-foreground">Module Roles:</span>{" "}
                    {moduleRolesSummary(detail) || "—"}
                  </p>
                  <p className="sm:col-span-2">
                    <span className="text-muted-foreground">Current Campuses:</span>{" "}
                    {campusSummary(detail)}
                  </p>
                </div>
              </section>

              {editPolicy.editable && editPolicy.mode === "multi" ? (
                <fieldset className="space-y-2">
                  <legend className="mb-1 block font-medium text-[var(--issm-ink)]">
                    Authorized campuses
                  </legend>
                  {campuses
                    .filter((campus) => campus.status === "ACTIVE")
                    .map((campus) => {
                      const checked = editCampusIds.includes(campus.id);
                      return (
                        <label key={campus.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={campus.name}
                            checked={checked}
                            onChange={() => {
                              setEditCampusIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== campus.id)
                                  : [...prev, campus.id],
                              );
                            }}
                          />
                          <span>
                            {campus.name}
                            {campus.code ? ` (${campus.code})` : ""}
                          </span>
                        </label>
                      );
                    })}
                </fieldset>
              ) : editPolicy.editable ? (
                <label className="block">
                  <span className="mb-1 block font-medium text-[var(--issm-ink)]">
                    Campus (single)
                  </span>
                  <select
                    aria-label="Campus"
                    value={editCampusIds[0] ?? ""}
                    onChange={(event) =>
                      setEditCampusIds(event.target.value ? [event.target.value] : [])
                    }
                    className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                  >
                    <option value="">Select a campus</option>
                    {campuses
                      .filter((campus) => campus.status === "ACTIVE")
                      .map((campus) => (
                        <option key={campus.id} value={campus.id}>
                          {campus.name}
                          {campus.code ? ` (${campus.code})` : ""}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}

              <p className="text-xs text-muted-foreground">
                {editPolicy.editable ? editPolicy.note : editPolicy.reason}
              </p>
            </div>
          ) : detail ? (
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
                  <p className="sm:col-span-2">
                    <span className="text-muted-foreground">Campuses</span>
                    <br />
                    {campusSummary(detail)}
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
                            {formatDisplayDateTime(item.at)}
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
