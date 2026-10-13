"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsDialogActions,
  AdmissionsDialogHeader,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  assignAdmissionsRoleAction,
  inviteAdmissionsStaffAction,
  listAdmissionsStaffHistoryAction,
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
  type AdmissionsEligibleUser,
  type AdmissionsMembershipStatus,
  type AdmissionsStaffHistoryItem,
  type AdmissionsStaffMembershipListItem,
  type AdmissionsStaffRole,
} from "@/types/admissions";

const BASE = "/admissions/team";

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
  configured,
  loadError,
}: {
  rows: AdmissionsStaffMembershipListItem[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  eligibleUsers: AdmissionsEligibleUser[];
  configured: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [historyFor, setHistoryFor] = useState<AdmissionsStaffMembershipListItem | null>(null);
  const [historyItems, setHistoryItems] = useState<AdmissionsStaffHistoryItem[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyPending, startHistory] = useTransition();

  const [assignResult, assignAction, assignPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) =>
      assignAdmissionsRoleAction(formData),
    null,
  );
  const [inviteResult, inviteAction, invitePending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) => {
      const result = await inviteAdmissionsStaffAction(formData);
      if (result.ok) {
        setAddOpen(false);
        router.refresh();
      }
      return result;
    },
    null,
  );
  const [updateResult, updateAction, updatePending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) =>
      updateAdmissionsRoleAction(formData),
    null,
  );
  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) =>
      setAdmissionsMembershipStatusAction(formData),
    null,
  );
  const [resetResult, resetAction, resetPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) =>
      sendAdmissionsStaffPasswordResetAction(formData),
    null,
  );

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pending = assignPending || invitePending || updatePending || statusPending || resetPending;
  const notice = inviteResult ?? assignResult ?? updateResult ?? statusResult ?? resetResult;

  function hrefFor(next: { page?: number; search?: string; status?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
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
    <div className="space-y-5">
      <AdmissionsPageHeader
        title="Team Access"
        description="Invite Admissions staff, assign roles, and manage membership status for this institution."
        actions={
          <Button type="button" disabled={!configured} onClick={() => setAddOpen(true)}>
            + Add Staff
          </Button>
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

      <AdmissionsSectionCard
        title="Assign Admissions role"
        description="Choose an existing institution user. This does not create accounts, change global roles, or grant Academics or Placements. Use Add Staff to invite a new person."
      >
        {configured && eligibleUsers.length === 0 ? (
          <AdmissionsEmptyState
            title="No eligible users available"
            description="Invite a new staff member with Add Staff, or they already have an Admissions membership."
          />
        ) : (
          <form action={assignAction} className="grid gap-3 md:grid-cols-[1fr_220px_auto]">
            <AdmissionsField id="userId" label="Institution user" required>
              <select
                id="userId"
                name="userId"
                required
                className={admissionsControlClassName}
                disabled={!configured}
              >
                <option value="">Select a user</option>
                {eligibleUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.full_name} ({user.email})
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="roleCode" label="Admissions role" required>
              <select
                id="roleCode"
                name="roleCode"
                required
                className={admissionsControlClassName}
                disabled={!configured}
              >
                {ADMISSIONS_STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ADMISSIONS_STAFF_ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <div className="flex items-end">
              <Button type="submit" variant="secondary" disabled={!configured || pending}>
                {assignPending ? "Assigning..." : "Assign role"}
              </Button>
            </div>
          </form>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Admissions team"
        description="One Admissions role per user. Deactivate or suspend instead of deleting. Search and pagination run on the server."
        count={
          <span className="text-[11px] font-semibold text-[var(--issm-muted)]">{total} members</span>
        }
      >
        <div className="space-y-4">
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
            <AdmissionsFilterBar>
              <AdmissionsField id="search" label="Search name or email" className="min-w-[12rem] flex-1">
                <Input id="search" name="search" defaultValue={search} maxLength={80} />
              </AdmissionsField>
              <AdmissionsField id="status" label="Status" className="w-[180px]">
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
              <div className="flex items-end">
                <Button type="submit" variant="secondary" size="sm">
                  Filter
                </Button>
              </div>
            </AdmissionsFilterBar>
          </form>

          {configured && rows.length === 0 && !loadError ? (
            <AdmissionsEmptyState
              title="No Admissions memberships match this filter"
              description="Adjust search or status, or invite staff with Add Staff."
            />
          ) : null}

          {rows.length > 0 ? (
            <>
              <div className="hidden md:block">
                <AdmissionsDataTable stickyHeader>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td className="font-medium">{row.full_name}</td>
                        <td>{row.email}</td>
                        <td>{ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]}</td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td>
                          <MembershipActions
                            row={row}
                            editing={editingId === row.id}
                            pending={pending}
                            onEdit={() => setEditingId(row.id)}
                            onCancel={() => setEditingId(null)}
                            onHistory={() => openHistory(row)}
                            updateAction={updateAction}
                            statusAction={statusAction}
                            resetAction={resetAction}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </AdmissionsDataTable>
              </div>

              <div className="grid gap-3 md:hidden">
                {rows.map((row) => (
                  <AdmissionsSectionCard
                    key={row.id}
                    inset
                    title={row.full_name}
                    description={row.email}
                    actions={<StatusBadge status={row.status} />}
                  >
                    <p className="m-0 mb-3 text-sm text-[var(--issm-muted)]">
                      {ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]}
                    </p>
                    <MembershipActions
                      row={row}
                      editing={editingId === row.id}
                      pending={pending}
                      onEdit={() => setEditingId(row.id)}
                      onCancel={() => setEditingId(null)}
                      onHistory={() => openHistory(row)}
                      updateAction={updateAction}
                      statusAction={statusAction}
                      resetAction={resetAction}
                    />
                  </AdmissionsSectionCard>
                ))}
              </div>
            </>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="m-0 text-[var(--issm-muted)]">
              Page {page} of {pageCount} · {total} memberships
            </p>
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={hrefFor({ page: Math.max(1, page - 1) })} aria-disabled={page <= 1}>
                  Previous
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={hrefFor({ page: Math.min(pageCount, page + 1) })}
                  aria-disabled={page >= pageCount}
                >
                  Next
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </AdmissionsSectionCard>

      {addOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
          <button
            type="button"
            className="absolute inset-0 bg-[var(--issm-navy)]/35"
            aria-label="Close Add Staff"
            onClick={() => setAddOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-staff-title"
            className="relative z-10 w-full max-w-lg rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-xl"
          >
            <AdmissionsDialogHeader
              title="Add Staff"
              description="Send an invite. The user sets their own password. Administrators never set or see staff passwords. Campus is assigned automatically from your campus."
            />
            <form action={inviteAction} className="mt-4 space-y-3">
              <AdmissionsField id="fullName" label="Full name" required>
                <Input id="fullName" name="fullName" required maxLength={80} autoComplete="name" />
              </AdmissionsField>
              <AdmissionsField id="email" label="Email" required>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  required
                  maxLength={160}
                  autoComplete="email"
                />
              </AdmissionsField>
              <AdmissionsField id="phone" label="Mobile">
                <Input id="phone" name="phone" type="tel" maxLength={20} autoComplete="tel" />
              </AdmissionsField>
              <AdmissionsField id="inviteRoleCode" label="Admissions role" required>
                <select
                  id="inviteRoleCode"
                  name="roleCode"
                  required
                  className={admissionsControlClassName}
                  defaultValue="COUNSELLOR"
                >
                  {ADMISSIONS_PROVISIONABLE_STAFF_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ADMISSIONS_STAFF_ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                Institution is locked to your authorized institution. Existing accounts are reused
                without creating duplicates.
              </p>
              {inviteResult && !inviteResult.ok ? (
                <p className="notice text-[11px]" role="alert">
                  {inviteResult.message}
                </p>
              ) : null}
              <AdmissionsDialogActions>
                <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={invitePending}>
                  {invitePending ? "Sending invite..." : "Send Invite"}
                </Button>
              </AdmissionsDialogActions>
            </form>
          </div>
        </div>
      ) : null}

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
            description="Invite, role, status, and password-reset actions for this membership will appear here."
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
                  {new Date(item.created_at).toLocaleString()}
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

function MembershipActions({
  row,
  editing,
  pending,
  onEdit,
  onCancel,
  onHistory,
  updateAction,
  statusAction,
  resetAction,
}: {
  row: AdmissionsStaffMembershipListItem;
  editing: boolean;
  pending: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onHistory: () => void;
  updateAction: (formData: FormData) => void;
  statusAction: (formData: FormData) => void;
  resetAction: (formData: FormData) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {editing ? (
        <form action={updateAction} className="flex flex-col gap-2 sm:flex-row">
          <input type="hidden" name="id" value={row.id} />
          <label className="sr-only" htmlFor={`role-${row.id}`}>
            Change Admissions role
          </label>
          <select
            id={`role-${row.id}`}
            name="roleCode"
            defaultValue={row.role_code}
            className={admissionsControlClassName}
            disabled={pending}
          >
            {ADMISSIONS_STAFF_ROLES.map((role) => (
              <option key={role} value={role}>
                {ADMISSIONS_STAFF_ROLE_LABELS[role as AdmissionsStaffRole]}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" disabled={pending}>
            Save role
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </form>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={onEdit} disabled={pending}>
          Change role
        </Button>
      )}

      <details className="rounded border border-[var(--issm-line)] px-2 py-1">
        <summary className="cursor-pointer text-[11px] font-semibold text-[var(--issm-muted)]">
          More actions
        </summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <form action={resetAction}>
            <input type="hidden" name="membershipId" value={row.id} />
            <Button type="submit" size="sm" variant="ghost" disabled={pending}>
              Send password reset
            </Button>
          </form>
          <Button type="button" size="sm" variant="ghost" onClick={onHistory} disabled={pending}>
            View history
          </Button>
        </div>
      </details>

      <div className="flex flex-wrap gap-2 border-t border-[var(--issm-line)] pt-2">
        {row.status !== "ACTIVE" ? (
          <StatusForm
            id={row.id}
            status="ACTIVE"
            label="Activate"
            pending={pending}
            action={statusAction}
            variant="secondary"
          />
        ) : null}
        {row.status !== "INACTIVE" ? (
          <StatusForm
            id={row.id}
            status="INACTIVE"
            label="Deactivate"
            confirmMessage="Deactivate this Admissions membership? The user will lose Admissions access unless they are a Super Admin."
            pending={pending}
            action={statusAction}
            variant="ghost"
          />
        ) : null}
        {row.status !== "SUSPENDED" ? (
          <StatusForm
            id={row.id}
            status="SUSPENDED"
            label="Suspend"
            confirmMessage="Suspend this Admissions membership? The user will lose Admissions access unless they are a Super Admin."
            pending={pending}
            action={statusAction}
            variant="ghost"
          />
        ) : null}
      </div>
    </div>
  );
}

function StatusForm({
  id,
  status,
  label,
  confirmMessage,
  pending,
  action,
  variant = "secondary",
}: {
  id: string;
  status: AdmissionsMembershipStatus;
  label: string;
  confirmMessage?: string;
  pending: boolean;
  action: (formData: FormData) => void;
  variant?: "secondary" | "ghost" | "outline";
}) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (confirmMessage && !window.confirm(confirmMessage)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <Button type="submit" size="sm" variant={variant} disabled={pending}>
        {label}
      </Button>
    </form>
  );
}
