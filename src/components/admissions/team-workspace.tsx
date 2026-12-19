"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { DataTablePagination, TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsDialogActions,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsModal,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  assignAdmissionsRoleAction,
  inviteAdmissionsStaffAction,
  listAdmissionsStaffHistoryAction,
  previewAdmissionsStaffRemovalAction,
  removeAdmissionsStaffAction,
  sendAdmissionsStaffPasswordResetAction,
  setAdmissionsMembershipStatusAction,
  updateAdmissionsRoleAction,
  type AdmissionsActionResult,
} from "@/server/actions/admissions";
import {
  ADMISSIONS_MEMBERSHIP_STATUS_LABELS,
  ADMISSIONS_MEMBERSHIP_STATUSES,
  ADMISSIONS_PROVISIONABLE_STAFF_ROLES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
  type AdmissionLeadEligibleCounsellor,
  type AdmissionsEligibleUser,
  type AdmissionsMembershipStatus,
  type AdmissionsStaffActiveWorkCounts,
  type AdmissionsStaffHistoryItem,
  type AdmissionsStaffMembershipListItem,
  type AdmissionsStaffRole,
  type AdmissionsStaffStatusCounts,
} from "@/types/admissions";

const BASE = "/admissions/team";

function normalizeInviteEmail(value: string) {
  return value.trim().toLowerCase();
}

function historyTitle(action: string) {
  switch (action) {
    case "ADMISSIONS_STAFF_INVITED":
      return "Staff invited";
    case "ADMISSIONS_STAFF_ASSIGNED":
      return "Membership assigned";
    case "ADMISSIONS_STAFF_ROLE_CHANGED":
      return "Role changed";
    case "ADMISSIONS_STAFF_STATUS_CHANGED":
      return "Status changed";
    case "ADMISSIONS_MODULE_ACCESS_GRANTED":
      return "Admissions module granted";
    case "ADMISSIONS_MODULE_ACCESS_REVOKED":
      return "Admissions module revoked";
    case "ADMISSIONS_STAFF_PASSWORD_RESET_SENT":
      return "Password reset sent";
    case "ADMISSIONS_MEMBERSHIP_REMOVED":
      return "Removed from Admissions";
    default:
      return action.replace(/^ADMISSIONS_/, "").replaceAll("_", " ");
  }
}

function historyDetail(item: AdmissionsStaffHistoryItem) {
  const before = item.before_json ?? {};
  const after = item.after_json ?? {};
  if (item.action === "ADMISSIONS_STAFF_ROLE_CHANGED") {
    const from = String(before.role_code ?? "");
    const to = String(after.role_code ?? "");
    if (from && to) {
      return `${ADMISSIONS_STAFF_ROLE_LABELS[from as AdmissionsStaffRole] ?? from} → ${ADMISSIONS_STAFF_ROLE_LABELS[to as AdmissionsStaffRole] ?? to}`;
    }
  }
  if (item.action === "ADMISSIONS_STAFF_STATUS_CHANGED") {
    const from = String(before.status ?? "");
    const to = String(after.status ?? "");
    if (from && to) return `${from} → ${to}`;
  }
  if (item.action === "ADMISSIONS_STAFF_INVITED") {
    const role = String(after.role_code ?? "");
    const delivery = String(after.delivery ?? "");
    const parts = [
      role ? ADMISSIONS_STAFF_ROLE_LABELS[role as AdmissionsStaffRole] ?? role : null,
      delivery && delivery !== "REUSED" ? `Delivery: ${delivery}` : null,
      after.reused ? "Existing account reused" : null,
    ].filter(Boolean);
    return parts.join(" · ") || null;
  }
  if (item.action === "ADMISSIONS_MEMBERSHIP_REMOVED") {
    const role = String(before.role_code ?? "");
    return role
      ? `Previous role: ${ADMISSIONS_STAFF_ROLE_LABELS[role as AdmissionsStaffRole] ?? role}`
      : null;
  }
  return null;
}

export function AdmissionsTeamWorkspace({
  rows,
  total,
  page,
  pageSize,
  search,
  status,
  eligibleUsers,
  reassignmentTargets,
  statusCounts,
  configured,
  canVerifyIdentity,
  loadError,
}: {
  rows: AdmissionsStaffMembershipListItem[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  eligibleUsers: AdmissionsEligibleUser[];
  reassignmentTargets: AdmissionLeadEligibleCounsellor[];
  statusCounts: AdmissionsStaffStatusCounts | null;
  configured: boolean;
  canVerifyIdentity: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [inviteSessionKey, setInviteSessionKey] = useState(0);
  const [roleRow, setRoleRow] = useState<AdmissionsStaffMembershipListItem | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    row: AdmissionsStaffMembershipListItem;
    status: AdmissionsMembershipStatus;
  } | null>(null);
  const [removeRow, setRemoveRow] = useState<AdmissionsStaffMembershipListItem | null>(null);
  const [historyFor, setHistoryFor] = useState<AdmissionsStaffMembershipListItem | null>(null);
  const [historyItems, setHistoryItems] = useState<AdmissionsStaffHistoryItem[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyPending, startHistory] = useTransition();
  const [filtersOpen, setFiltersOpen] = useState(false);

  function openAddStaff() {
    // Remount the invite form so prior useActionState errors cannot leak into a blank modal.
    setInviteSessionKey((key) => key + 1);
    setAddOpen(true);
  }

  function closeAddStaff() {
    setAddOpen(false);
  }

  const [assignResult, assignAction, assignPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const result = await assignAdmissionsRoleAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(assignResult);
  const [updateResult, updateAction, updatePending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const result = await updateAdmissionsRoleAction(formData);
      if (result.ok) {
        setRoleRow(null);
        router.refresh();
      }
      return result;
    },
    null,
  );
  useActionResultToast(updateResult);
  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const result = await setAdmissionsMembershipStatusAction(formData);
      if (result.ok) {
        setStatusTarget(null);
        router.refresh();
      }
      return result;
    },
    null,
  );
  useActionResultToast(statusResult);
  const [resetResult, resetAction, resetPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const result = await sendAdmissionsStaffPasswordResetAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(resetResult);
  const [removeResult, removeAction, removePending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const result = await removeAdmissionsStaffAction(formData);
      if (result.ok) {
        setRemoveRow(null);
        router.refresh();
      }
      return result;
    },
    null,
  );
  useActionResultToast(removeResult);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pending =
    assignPending || updatePending || statusPending || resetPending || removePending;
  // Invite failures stay inside the Add Staff modal only — never mirror them on the page banner.
  const notice =
    removeResult ?? assignResult ?? updateResult ?? statusResult ?? resetResult;
  const hasActiveFilters = Boolean(search.trim()) || (status && status !== "ALL");

  function hrefFor(next: {
    page?: number;
    search?: string;
    status?: string;
    pageSize?: number;
  }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(next.pageSize ?? pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    return `${BASE}?${params.toString()}`;
  }

  function openHistory(row: AdmissionsStaffMembershipListItem) {
    setHistoryFor(row);
    setHistoryItems([]);
    setHistoryError(null);
    startHistory(async () => {
      const result = await listAdmissionsStaffHistoryAction({ membershipId: row.id });
      if (!result.ok) {
        setHistoryError(result.message);
        return;
      }
      setHistoryItems(result.items);
    });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <AdmissionsPageHeader
        size="compact"
        title="Team Access"
        description="Manage Admissions staff, roles and access."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <a href="/admissions/settings/communication-permissions">Communication permissions</a>
            </Button>
            <Button type="button" disabled={!configured} onClick={openAddStaff}>
              + Add Staff
            </Button>
          </div>
        }
      />

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Team Access is ready in code. Connect the development Supabase project and apply the Admissions access foundation migration before assigning roles."
        />
      ) : null}

      {configured && loadError ? (
        <AdmissionsErrorState title="Unable to load Admissions team" description={loadError} />
      ) : null}

      {notice && !notice.ok ? (
        <p className="notice text-[11px]" role="alert">
          {notice.message}
        </p>
      ) : null}
      {notice && notice.ok ? (
        <p className="text-[11px] font-bold text-[var(--issm-brand-dark)]" role="status">
          {notice.message}
        </p>
      ) : null}

      {statusCounts ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <AdmissionsStatCard label="Total Staff" value={statusCounts.total} className="!py-2" />
          <AdmissionsStatCard
            label="Active"
            value={statusCounts.active}
            tone="success"
            className="!py-2"
          />
          <AdmissionsStatCard
            label="Suspended"
            value={statusCounts.suspended}
            tone="warning"
            className="!py-2"
          />
          <AdmissionsStatCard
            label="Inactive"
            value={statusCounts.inactive}
            tone="default"
            className="!py-2"
          />
        </div>
      ) : null}

      <AdmissionsSectionCard title="Assign Admissions Role">
        {configured && eligibleUsers.length === 0 ? (
          <AdmissionsEmptyState
            title="No eligible users available"
            description="Invite a new staff member with Add Staff, or they already have an Admissions membership."
          />
        ) : (
          <form data-issm-confirm="save"
            action={assignAction}
            className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(12rem,0.9fr)_auto] md:items-end"
          >
            <AdmissionsField id="userId" label="Staff Member" required>
              <select
                id="userId"
                name="userId"
                required
                className={admissionsControlClassName}
                disabled={!configured || pending}
              >
                <option value="">Select staff</option>
                {eligibleUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.full_name} ({user.email})
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="roleCode" label="Admissions Role" required>
              <select
                id="roleCode"
                name="roleCode"
                required
                className={admissionsControlClassName}
                disabled={!configured || pending}
                defaultValue="COUNSELLOR"
              >
                {ADMISSIONS_STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ADMISSIONS_STAFF_ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <div className="flex items-end">
              <Button type="submit" variant="secondary" disabled={!configured || pending} loading={assignPending} loadingLabel="Assigning role...">
                Assign Role
              </Button>
            </div>
          </form>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Admissions Team"
        count={
          <span className="text-[11px] font-semibold text-[var(--issm-muted)]">
            {total} {total === 1 ? "member" : "members"}
          </span>
        }
      >
        <div className="space-y-3">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              router.push(
                hrefFor({
                  page: 1,
                  search: String(form.get("search") ?? ""),
                  status: String(form.get("status") ?? status),
                }),
              );
            }}
          >
            <AdmissionsFilterBar className="items-end">
              <AdmissionsField
                id="search"
                label="Search by name or email"
                className="min-w-0 w-full basis-full sm:min-w-[14rem] sm:w-auto sm:flex-[2]"
              >
                <Input
                  id="search"
                  name="search"
                  defaultValue={search}
                  maxLength={80}
                  placeholder="Search by name or email"
                />
              </AdmissionsField>
              <AdmissionsField id="status" label="Status" className="w-[9.5rem]">
                <select
                  id="status"
                  name="status"
                  defaultValue={status}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">All</option>
                  {ADMISSIONS_MEMBERSHIP_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {ADMISSIONS_MEMBERSHIP_STATUS_LABELS[value]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <div className="relative flex items-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  Filters
                </Button>
                <Button type="submit" variant="secondary" size="sm">
                  Apply
                </Button>
                {filtersOpen ? (
                  <div className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-md">
                    <p className="m-0 mb-2 text-[11px] font-semibold text-[var(--issm-muted)]">
                      Additional filters
                    </p>
                    <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                      Role filtering uses the Assign Role and Change Role flows. Status is available
                      in the toolbar.
                    </p>
                  </div>
                ) : null}
              </div>
            </AdmissionsFilterBar>
          </form>

          {configured && rows.length === 0 && !loadError && !hasActiveFilters ? (
            <AdmissionsEmptyState
              title="No Admissions team members found."
              description="Invite staff with Add Staff to grant Admissions access for this institution."
              action={
                <Button type="button" disabled={!configured} onClick={openAddStaff}>
                  + Add Staff
                </Button>
              }
            />
          ) : null}

          {configured && rows.length === 0 && !loadError && hasActiveFilters ? (
            <AdmissionsEmptyState
              title="No staff match these filters."
              description="Clear search or status to see the full Admissions team."
              action={
                <Button asChild variant="secondary" size="sm">
                  <Link href={hrefFor({ page: 1, search: "", status: "ALL" })}>Clear Filters</Link>
                </Button>
              }
            />
          ) : null}

          {rows.length > 0 ? (
            <>
              <div className="hidden md:block">
                <AdmissionsDataTable>
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Email</th>
                      <th>Admissions Role</th>
                      <th>
                        <TableHeaderFilter
                          label="Status"
                          value={status}
                          options={ADMISSIONS_MEMBERSHIP_STATUSES.map((value) => ({
                            value,
                            label: ADMISSIONS_MEMBERSHIP_STATUS_LABELS[value],
                          }))}
                          onChange={(value) => {
                            router.push(hrefFor({ status: value, page: 1 }));
                          }}
                        />
                      </th>
                      <th>Assigned Work</th>
                      <th className="w-[1%] whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id} className="h-11">
                        <td className="font-medium">{row.full_name}</td>
                        <td className="text-[var(--issm-muted)]">{row.email}</td>
                        <td>
                          <span className="inline-flex max-w-[14rem] truncate rounded border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--issm-ink)]">
                            {ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]}
                          </span>
                        </td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="tabular-nums text-[var(--issm-muted)]">
                          {(row.assigned_lead_count ?? 0) > 0
                            ? `${row.assigned_lead_count} leads`
                            : "—"}
                        </td>
                        <td>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={pending}
                              onClick={() => setRoleRow(row)}
                            >
                              Change Role
                            </Button>
                            <TeamRowMenu
                              row={row}
                              pending={pending}
                              onHistory={() => openHistory(row)}
                              onStatus={(next) => setStatusTarget({ row, status: next })}
                              onRemove={() => setRemoveRow(row)}
                              resetAction={resetAction}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </AdmissionsDataTable>
              </div>

              <div className="grid gap-2 md:hidden">
                {rows.map((row) => (
                  <div
                    key={row.id}
                    className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="m-0 truncate text-sm font-semibold text-[var(--issm-ink)]">
                          {row.full_name}
                        </p>
                        <p className="m-0 truncate text-[11px] text-[var(--issm-muted)]">
                          {row.email}
                        </p>
                      </div>
                      <StatusBadge status={row.status} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded border border-[var(--issm-line)] px-1.5 py-0.5 text-[11px] font-semibold">
                        {ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]}
                      </span>
                      {(row.assigned_lead_count ?? 0) > 0 ? (
                        <span className="text-[11px] text-[var(--issm-muted)]">
                          {row.assigned_lead_count} leads
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setRoleRow(row)}
                      >
                        Change Role
                      </Button>
                      <TeamRowMenu
                        row={row}
                        pending={pending}
                        onHistory={() => openHistory(row)}
                        onStatus={(next) => setStatusTarget({ row, status: next })}
                        onRemove={() => setRemoveRow(row)}
                        resetAction={resetAction}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <DataTablePagination
            className="border-t border-[var(--issm-line)] pt-3"
            page={page}
            totalPages={pageCount}
            total={total}
            pageSize={pageSize}
            pending={pending}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
            getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
            alwaysShow
          />
        </div>
      </AdmissionsSectionCard>

      <AddStaffInviteModal
        open={addOpen}
        sessionKey={inviteSessionKey}
        canVerifyIdentity={canVerifyIdentity}
        onClose={closeAddStaff}
        onSuccess={() => {
          closeAddStaff();
          router.refresh();
        }}
      />

      <ChangeRoleModal
        row={roleRow}
        pending={updatePending}
        result={updateResult}
        action={updateAction}
        onClose={() => setRoleRow(null)}
      />

      <StatusConfirmModal
        target={statusTarget}
        pending={statusPending}
        result={statusResult}
        action={statusAction}
        onClose={() => setStatusTarget(null)}
      />

      <RemoveStaffModal
        row={removeRow}
        pending={removePending}
        result={removeResult}
        action={removeAction}
        reassignmentTargets={reassignmentTargets}
        onClose={() => setRemoveRow(null)}
      />

      <AdmissionsDrawer
        open={Boolean(historyFor)}
        onClose={() => setHistoryFor(null)}
        title={historyFor ? `History · ${historyFor.full_name}` : "History"}
        description={historyFor?.email}
      >
        {historyPending ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">Loading history…</p>
        ) : null}
        {historyError ? (
          <AdmissionsErrorState title="Unable to load history" description={historyError} />
        ) : null}
        {!historyPending && !historyError && historyItems.length === 0 ? (
          <AdmissionsEmptyState
            title="No staff administration events yet"
            description="Invite, role, status, and removal actions for this membership will appear here."
          />
        ) : null}
        <ul className="m-0 list-none space-y-3 p-0">
          {historyItems.map((item) => {
            const detail = historyDetail(item);
            return (
              <li
                key={item.id}
                className="rounded border border-[var(--issm-line)] px-3 py-2 text-[length:var(--issm-adm-meta)]"
              >
                <p className="m-0 font-semibold text-[var(--issm-ink)]">{historyTitle(item.action)}</p>
                {detail ? <p className="m-0 mt-0.5 text-[var(--issm-muted)]">{detail}</p> : null}
                <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
                  {formatDisplayDateTime(item.created_at)}
                  {item.actor_name ? ` · By: ${item.actor_name}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      </AdmissionsDrawer>
    </div>
  );
}

function toneForMembershipStatus(status: AdmissionsMembershipStatus) {
  switch (status) {
    case "ACTIVE":
      return "success" as const;
    case "SUSPENDED":
      return "danger" as const;
    case "INACTIVE":
    default:
      return "neutral" as const;
  }
}

function StatusBadge({ status }: { status: AdmissionsMembershipStatus }) {
  return (
    <AdmissionsStatusBadge
      label={ADMISSIONS_MEMBERSHIP_STATUS_LABELS[status]}
      tone={toneForMembershipStatus(status)}
    />
  );
}

function AddStaffInviteModal({
  open,
  sessionKey,
  canVerifyIdentity,
  onClose,
  onSuccess,
}: {
  open: boolean;
  sessionKey: number;
  canVerifyIdentity: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  if (!open) return null;
  return (
    <AddStaffInviteSession
      key={sessionKey}
      canVerifyIdentity={canVerifyIdentity}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}

function AddStaffInviteSession({
  canVerifyIdentity,
  onClose,
  onSuccess,
}: {
  canVerifyIdentity: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [email, setEmail] = useState("");
  const [verifiedIdentity, setVerifiedIdentity] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [inviteResult, inviteAction, invitePending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const fullName = String(formData.get("fullName") ?? "").trim();
      const nextEmail = normalizeInviteEmail(String(formData.get("email") ?? ""));
      const roleCode = String(formData.get("roleCode") ?? "").trim();

      if (!fullName) {
        return { ok: false as const, message: "Enter the staff member's full name." };
      }
      if (!nextEmail) {
        return { ok: false as const, message: "Enter a work email address." };
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return { ok: false as const, message: "Enter a valid email address." };
      }
      if (!roleCode) {
        return { ok: false as const, message: "Select an Admissions role." };
      }

      const result = await inviteAdmissionsStaffAction(formData);
      if (result.ok) onSuccess();
      return result;
    },
    null,
  );
  useActionResultToast(inviteResult);

  const serverError =
    inviteResult &&
    !inviteResult.ok &&
    submittedEmail !== null &&
    normalizeInviteEmail(email) === submittedEmail
      ? inviteResult.message
      : null;
  const errorMessage = clientError ?? serverError;

  return (
    <AdmissionsModal
      open
      onClose={invitePending ? () => undefined : onClose}
      title="Add Staff"
      description="Enter the staff member's details and select their role. They will receive an email to set up their password."
      size="sm"
      className="sm:max-w-md"
      footer={
        <AdmissionsDialogActions className="mt-0 w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
          <Button
            type="button"
            variant="ghost"
            className="w-full sm:w-auto"
            disabled={invitePending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="add-staff-form"
            className="w-full sm:w-auto"
            disabled={invitePending}
           loading={invitePending} loadingLabel="Sending invitation...">
            Send Invitation
          </Button>
        </AdmissionsDialogActions>
      }
    >
      <form
        data-issm-confirm="save"
        id="add-staff-form"
        action={inviteAction}
        className="space-y-3"
        onSubmit={(event) => {
          const form = event.currentTarget;
          const payload = new FormData(form);
          const fullName = String(payload.get("fullName") ?? "").trim();
          const nextEmail = normalizeInviteEmail(String(payload.get("email") ?? ""));
          const roleCode = String(payload.get("roleCode") ?? "").trim();
          if (!fullName || !nextEmail || !roleCode) {
            event.preventDefault();
            setClientError("Full name, email, and Admissions role are required.");
            return;
          }
          setSubmittedEmail(nextEmail);
          setClientError(null);
        }}
      >
        <AdmissionsField id="fullName" label="Full Name" required>
          <Input
            id="fullName"
            name="fullName"
            required
            maxLength={80}
            autoComplete="name"
            className="w-full"
            disabled={invitePending}
          />
        </AdmissionsField>
        <AdmissionsField id="email" label="Email Address" required>
          <Input
            id="email"
            name="email"
            type="email"
            required
            maxLength={160}
            autoComplete="email"
            className="w-full"
            value={email}
            disabled={invitePending}
            onChange={(event) => {
              setEmail(event.target.value);
              setVerifiedIdentity(false);
              setClientError(null);
            }}
          />
        </AdmissionsField>
        <AdmissionsField id="phone" label="Mobile Number">
          <Input
            id="phone"
            name="phone"
            type="tel"
            maxLength={20}
            autoComplete="tel"
            className="w-full"
            disabled={invitePending}
          />
        </AdmissionsField>
        <AdmissionsField id="inviteRoleCode" label="Admissions Role" required>
          <select
            id="inviteRoleCode"
            name="roleCode"
            required
            className={admissionsControlClassName}
            defaultValue="COUNSELLOR"
            disabled={invitePending}
          >
            {ADMISSIONS_PROVISIONABLE_STAFF_ROLES.map((role) => (
              <option key={role} value={role}>
                {ADMISSIONS_STAFF_ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </AdmissionsField>
        {canVerifyIdentity ? (
          <label className="flex items-start gap-2 text-xs text-[var(--issm-muted)]">
            <input
              type="checkbox"
              name="verifiedIdentity"
              value="yes"
              checked={verifiedIdentity}
              disabled={invitePending}
              onChange={(event) => setVerifiedIdentity(event.target.checked)}
            />
            I verified that this email belongs to a current institutional staff member.
          </label>
        ) : null}
        <p className="m-0 text-[12px] leading-snug text-[var(--issm-muted)]">
          Staff members can access features based on their assigned role and permissions.
        </p>
        {errorMessage ? (
          <p className="notice m-0 text-[11px] sm:text-xs" role="alert">
            {errorMessage}
          </p>
        ) : null}
      </form>
    </AdmissionsModal>
  );
}

function TeamRowMenu({
  row,
  pending,
  onHistory,
  onStatus,
  onRemove,
  resetAction,
}: {
  row: AdmissionsStaffMembershipListItem;
  pending: boolean;
  onHistory: () => void;
  onStatus: (status: AdmissionsMembershipStatus) => void;
  onRemove: () => void;
  resetAction: (formData: FormData) => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuHeight = menuRef.current?.offsetHeight ?? 220;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < menuHeight + 8 ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4;
      setCoords({ top, right: window.innerWidth - rect.right });
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-8 w-8 items-center justify-center rounded border border-[var(--issm-line)] text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
        aria-label={`More actions for ${row.full_name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={pending}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
        <span className="sr-only">More actions</span>
      </button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              className="fixed z-[80] min-w-[12rem] rounded border border-[var(--issm-line)] bg-white p-1 shadow-md"
              style={{ top: coords.top, right: coords.right }}
            >
              <button
                type="button"
                role="menuitem"
                className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                onClick={() => {
                  setOpen(false);
                  onHistory();
                }}
              >
                View Details
              </button>
              <form data-issm-confirm="save"
                action={resetAction}
                onSubmit={() => setOpen(false)}
                className="block"
              >
                <input type="hidden" name="membershipId" value={row.id} />
                <button
                  type="submit"
                  role="menuitem"
                  className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                  disabled={pending}
                >
                  Send password reset
                </button>
              </form>
              {row.status !== "ACTIVE" ? (
                <button
                  type="button"
                  role="menuitem"
                  className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                  onClick={() => {
                    setOpen(false);
                    onStatus("ACTIVE");
                  }}
                >
                  Activate
                </button>
              ) : null}
              {row.status !== "INACTIVE" ? (
                <button
                  type="button"
                  role="menuitem"
                  className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                  onClick={() => {
                    setOpen(false);
                    onStatus("INACTIVE");
                  }}
                >
                  Deactivate
                </button>
              ) : null}
              {row.status !== "SUSPENDED" ? (
                <button
                  type="button"
                  role="menuitem"
                  className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                  onClick={() => {
                    setOpen(false);
                    onStatus("SUSPENDED");
                  }}
                >
                  Suspend
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="block w-full rounded px-2 py-1.5 text-left text-xs font-semibold text-[var(--issm-danger)] hover:bg-[var(--issm-brand-soft)]"
                onClick={() => {
                  setOpen(false);
                  onRemove();
                }}
              >
                Remove from Admissions
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function ChangeRoleModal({
  row,
  pending,
  result,
  action,
  onClose,
}: {
  row: AdmissionsStaffMembershipListItem | null;
  pending: boolean;
  result: AdmissionsActionResult | null;
  action: (formData: FormData) => void;
  onClose: () => void;
}) {
  return (
    <AdmissionsModal
      open={Boolean(row)}
      onClose={onClose}
      title="Change Admissions Role"
      description="Updates Admissions membership only. Does not change global platform roles."
      size="sm"
      footer={
        <AdmissionsDialogActions>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="change-role-form" disabled={pending || !row} loading={pending} loadingLabel="Updating role...">
            Update Role
          </Button>
        </AdmissionsDialogActions>
      }
    >
      {row ? (
        <form data-issm-confirm="save" id="change-role-form" action={action} className="space-y-3">
          <input type="hidden" name="id" value={row.id} />
          <AdmissionsField id="change-staff" label="Staff">
            <Input id="change-staff" value={`${row.full_name} · ${row.email}`} readOnly />
          </AdmissionsField>
          <AdmissionsField id="change-current-role" label="Current Role">
            <Input
              id="change-current-role"
              value={ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]}
              readOnly
            />
          </AdmissionsField>
          <AdmissionsField id={`role-${row.id}`} label="New Role" required>
            <select
              id={`role-${row.id}`}
              name="roleCode"
              defaultValue={row.role_code}
              className={admissionsControlClassName}
              disabled={pending}
            >
              {ADMISSIONS_STAFF_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ADMISSIONS_STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </AdmissionsField>
          {result && !result.ok ? (
            <p className="notice text-[11px]" role="alert">
              {result.message}
            </p>
          ) : null}
        </form>
      ) : null}
    </AdmissionsModal>
  );
}

function StatusConfirmModal({
  target,
  pending,
  result,
  action,
  onClose,
}: {
  target: { row: AdmissionsStaffMembershipListItem; status: AdmissionsMembershipStatus } | null;
  pending: boolean;
  result: AdmissionsActionResult | null;
  action: (formData: FormData) => void;
  onClose: () => void;
}) {
  if (!target) return null;

  const { row, status } = target;
  const title =
    status === "ACTIVE"
      ? `Activate ${row.full_name}?`
      : status === "SUSPENDED"
        ? `Suspend ${row.full_name}?`
        : `Deactivate ${row.full_name}?`;
  const description =
    status === "ACTIVE"
      ? "Restores Admissions access for this institution if module policy allows."
      : status === "SUSPENDED"
        ? "Temporary restriction. Membership is retained as Suspended and Admissions module access is revoked (unless Super Admin). Use when access should pause and likely return."
        : "Long-term / offboarding state. Membership is retained as Inactive and Admissions module access is revoked (unless Super Admin). Does not delete the global user account or reassign owned work.";

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <AdmissionsDialogActions>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="status-confirm-form" disabled={pending}>
            {pending
              ? status === "ACTIVE"
                ? "Activating..."
                : status === "SUSPENDED"
                  ? "Suspending..."
                  : "Deactivating..."
              : status === "ACTIVE"
                ? "Activate"
                : status === "SUSPENDED"
                  ? "Suspend"
                  : "Deactivate"}
          </Button>
        </AdmissionsDialogActions>
      }
    >
      <form data-issm-confirm="save" id="status-confirm-form" action={action}>
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="status" value={status} />
        {result && !result.ok ? (
          <p className="notice text-[11px]" role="alert">
            {result.message}
          </p>
        ) : null}
      </form>
    </AdmissionsModal>
  );
}

function RemoveStaffModal({
  row,
  pending,
  result,
  action,
  reassignmentTargets,
  onClose,
}: {
  row: AdmissionsStaffMembershipListItem | null;
  pending: boolean;
  result: AdmissionsActionResult | null;
  action: (formData: FormData) => void;
  reassignmentTargets: AdmissionLeadEligibleCounsellor[];
  onClose: () => void;
}) {
  if (!row) return null;
  return (
    <RemoveStaffModalBody
      key={row.id}
      row={row}
      pending={pending}
      result={result}
      action={action}
      reassignmentTargets={reassignmentTargets}
      onClose={onClose}
    />
  );
}

function RemoveStaffModalBody({
  row,
  pending,
  result,
  action,
  reassignmentTargets,
  onClose,
}: {
  row: AdmissionsStaffMembershipListItem;
  pending: boolean;
  result: AdmissionsActionResult | null;
  action: (formData: FormData) => void;
  reassignmentTargets: AdmissionLeadEligibleCounsellor[];
  onClose: () => void;
}) {
  const [previewPending, startPreview] = useTransition();
  const [work, setWork] = useState<AdmissionsStaffActiveWorkCounts | null>(null);
  const [canRemove, setCanRemove] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [reassignTo, setReassignTo] = useState("");

  useEffect(() => {
    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      startPreview(async () => {
        const preview = await previewAdmissionsStaffRemovalAction({ membershipId: row.id });
        if (cancelled) return;
        if (!preview.ok) {
          setPreviewError(preview.message);
          setWork(null);
          setCanRemove(false);
          return;
        }
        setWork(preview.work);
        setCanRemove(preview.canRemove);
        setPreviewError(preview.message ?? null);
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [row.id]);

  const targets = reassignmentTargets.filter((target) => target.id !== row.user_id);
  const needsReassign = Boolean(work && !canRemove);

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title={`Remove ${row.full_name} from Admissions?`}
      description="This removes the staff member from Admissions only. Their user account and other module access will remain."
      size="sm"
      footer={
        <AdmissionsDialogActions>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {needsReassign ? (
            <Button
              type="submit"
              form="remove-staff-form"
              disabled={pending || previewPending || !reassignTo}
             loading={pending} loadingLabel="Reassigning...">
              {"Reassign & Remove"}
            </Button>
          ) : (
            <Button
              type="submit"
              form="remove-staff-form"
              disabled={pending || previewPending || !canRemove}
              className="bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
             loading={pending} loadingLabel="Removing...">
              Remove from Admissions
            </Button>
          )}
        </AdmissionsDialogActions>
      }
    >
      <form data-issm-confirm="delete" id="remove-staff-form" action={action} className="space-y-3">
        <input type="hidden" name="id" value={row.id} />
        {needsReassign && reassignTo ? (
          <input type="hidden" name="reassignToUserId" value={reassignTo} />
        ) : null}

        {previewPending ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">Checking active ownership…</p>
        ) : null}

        {previewError && needsReassign ? (
          <p className="notice text-[11px]" role="alert">
            {previewError}
          </p>
        ) : null}

        {work && needsReassign ? (
          <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
            <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
              Unable to remove this staff member because they still own active Admissions work.
            </p>
            <ul className="mt-2 space-y-1 text-[12px] text-[var(--issm-muted)]">
              {work.assignedLeads > 0 ? <li>{work.assignedLeads} Assigned Leads</li> : null}
              {work.openFollowUps > 0 ? <li>{work.openFollowUps} Open Follow-ups</li> : null}
              {work.openTasks > 0 ? <li>{work.openTasks} Tasks</li> : null}
              {work.activePanelAssignments > 0 ? (
                <li>{work.activePanelAssignments} Interview panel assignments</li>
              ) : null}
            </ul>
            <AdmissionsField
              id="reassignToUserId"
              label="Reassign all active work to"
              className="mt-3"
              required
            >
              <select
                id="reassignToUserId"
                className={admissionsControlClassName}
                value={reassignTo}
                onChange={(event) => setReassignTo(event.target.value)}
                required
                disabled={pending}
              >
                <option value="">Select eligible staff</option>
                {targets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.full_name} (
                    {ADMISSIONS_STAFF_ROLE_LABELS[target.role_code as AdmissionsStaffRole] ??
                      target.role_code}
                    )
                  </option>
                ))}
              </select>
            </AdmissionsField>
          </div>
        ) : null}

        {work && canRemove ? (
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">
            This removes Admissions membership only. Their global user account and other module
            access will remain.
          </p>
        ) : null}

        {result && !result.ok ? (
          <p className="notice text-[11px]" role="alert">
            {result.message}
          </p>
        ) : null}
      </form>
    </AdmissionsModal>
  );
}
