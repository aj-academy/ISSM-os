"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { AdmissionsStatusBadge } from "@/components/admissions/ui";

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
    <div className="space-y-6">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Team Access is ready in code. Connect the development Supabase project and apply the
              Admissions access foundation migration before assigning roles.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load Admissions team</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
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

      <Card>
        <CardHeader>
          <CardTitle>Assign Admissions role</CardTitle>
          <CardDescription>
            Choose an existing institution user. This does not create accounts, change global roles,
            or grant Academics or Placements.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {configured && eligibleUsers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No eligible users are available. Create the person in shared user management first, or
              they already have an Admissions membership.
            </p>
          ) : (
            <form action={assignAction} className="grid gap-3 md:grid-cols-[1fr_220px_auto]">
              <div className="issm-field">
                <label htmlFor="userId">Institution user</label>
                <select id="userId" name="userId" required className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" disabled={!configured}>
                  <option value="">Select a user</option>
                  {eligibleUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.full_name} ({user.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="issm-field">
                <label htmlFor="roleCode">Admissions role</label>
                <select id="roleCode" name="roleCode" required className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" disabled={!configured}>
                  {ADMISSIONS_STAFF_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ADMISSIONS_STAFF_ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={!configured || pending}>
                  {assignPending ? "Assigning..." : "Assign role"}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Admissions team</CardTitle>
            <CardDescription>
              One Admissions role per user. Deactivate or suspend instead of deleting. Search and
              pagination run on the server.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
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
            <div className="issm-field">
              <label htmlFor="search">Search name or email</label>
              <Input id="search" name="search" defaultValue={search} maxLength={80} />
            </div>
            <div className="issm-field">
              <label htmlFor="status">Status</label>
              <select id="status" name="status" defaultValue={status} className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="ALL">All</option>
                {ADMISSIONS_MEMBERSHIP_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {ADMISSIONS_MEMBERSHIP_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button type="submit" variant="secondary">
                Filter
              </Button>
            </div>
          </form>

          {configured && rows.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">No Admissions memberships match this filter.</p>
          ) : null}

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Name</th>
                  <th className="py-2 pr-3 font-semibold">Email</th>
                  <th className="py-2 pr-3 font-semibold">Role</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b align-top">
                    <td className="py-3 pr-3 font-medium">{row.full_name}</td>
                    <td className="py-3 pr-3">{row.email}</td>
                    <td className="py-3 pr-3">{ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]}</td>
                    <td className="py-3 pr-3">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="py-3">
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
            </table>
          </div>

          <div className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <Card key={row.id}>
                <CardHeader>
                  <CardTitle className="text-base">{row.full_name}</CardTitle>
                  <CardDescription>{row.email}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm">
                    {ADMISSIONS_STAFF_ROLE_LABELS[row.role_code]} · <StatusBadge status={row.status} />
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
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="text-muted-foreground">
              Page {page} of {pageCount} · {total} memberships
            </p>
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={hrefFor({ page: Math.max(1, page - 1) })} aria-disabled={page <= 1}>
                  Previous
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href={hrefFor({ page: Math.min(pageCount, page + 1) })} aria-disabled={page >= pageCount}>
                  Next
                </Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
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
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
      <div className="flex flex-wrap gap-2">
        {row.status !== "ACTIVE" ? (
          <StatusForm
            id={row.id}
            status="ACTIVE"
            label="Activate"
            pending={pending}
            action={statusAction}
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
}: {
  id: string;
  status: AdmissionsMembershipStatus;
  label: string;
  confirmMessage?: string;
  pending: boolean;
  action: (formData: FormData) => void;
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
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {label}
      </Button>
    </form>
  );
}
