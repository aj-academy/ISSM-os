"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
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
  setAdmissionsMembershipStatusAction,
  updateAdmissionsRoleAction,
  type AdmissionsActionResult,
} from "@/server/actions/admissions";
import {
  ADMISSIONS_MEMBERSHIP_STATUS_LABELS,
  ADMISSIONS_MEMBERSHIP_STATUSES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
  type AdmissionsEligibleUser,
  type AdmissionsMembershipStatus,
  type AdmissionsStaffMembershipListItem,
  type AdmissionsStaffRole,
} from "@/types/admissions";

const BASE = "/admissions/team";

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
  const [assignResult, assignAction, assignPending] = useActionState(
    async (_prev: AdmissionsActionResult | null, formData: FormData) =>
      assignAdmissionsRoleAction(formData),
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

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pending = assignPending || updatePending || statusPending;
  const notice = assignResult ?? updateResult ?? statusResult;

  function hrefFor(next: { page?: number; search?: string; status?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    return `${BASE}?${params.toString()}`;
  }

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title="Team Access"
        description="Assign and manage Admissions staff memberships for this institution."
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
        description="Choose an existing institution user. This does not create accounts, change global roles, or grant Academics or Placements."
      >
        {configured && eligibleUsers.length === 0 ? (
          <AdmissionsEmptyState
            title="No eligible users available"
            description="Create the person in shared user management first, or they already have an Admissions membership."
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
              <Button type="submit" disabled={!configured || pending}>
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
              description="Adjust search or status, or assign a role to an eligible institution user."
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
                            updateAction={updateAction}
                            statusAction={statusAction}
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
                      updateAction={updateAction}
                      statusAction={statusAction}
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
  updateAction,
  statusAction,
}: {
  row: AdmissionsStaffMembershipListItem;
  editing: boolean;
  pending: boolean;
  onEdit: () => void;
  onCancel: () => void;
  updateAction: (formData: FormData) => void;
  statusAction: (formData: FormData) => void;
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
