"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicsStaffInviteWizard,
  type StaffInviteSelectOptions,
} from "@/components/academic/academics-staff-invite-wizard";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import {
  AdmissionsStatusBadge,
  type AdmissionsStatusTone,
} from "@/components/admissions/ui/status-badge";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ACADEMICS_ACCOUNT_STATUS_LABELS,
  ACADEMICS_INVITATION_LIFECYCLE_LABELS,
  ACADEMICS_INVITATION_LIFECYCLE_STATUSES,
  type AcademicsInvitationLifecycleStatus,
} from "@/lib/academic/staff-invitation-status";
import { ACADEMICS_STAFF_ROLE_LABELS } from "@/lib/academic/staff-invite-roles";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  removeAcademicsStaffMemberAction,
  resendAcademicsStaffInvitationAction,
  setAcademicsStaffStatusAction,
  updateAcademicsStaffMemberAction,
} from "@/server/actions/academic-mapping";
import type { AcademicsTeamMember } from "@/types/academics-staff";

function effectiveAccountStatus(
  row: AcademicsTeamMember,
): AcademicsTeamMember["accountStatus"] {
  if (row.accountStatus === "SUSPENDED") return "SUSPENDED";
  if (row.accountStatus === "INACTIVE" || row.academicsAccessStatus === "INACTIVE") {
    return "INACTIVE";
  }
  return "ACTIVE";
}

function accountBadgeTone(
  accountStatus: AcademicsTeamMember["accountStatus"],
): AdmissionsStatusTone {
  if (accountStatus === "ACTIVE") return "success";
  return "danger";
}

function lifecycleTextTone(status: AcademicsInvitationLifecycleStatus): string {
  switch (status) {
    case "INVITATION_ACCEPTED":
    case "EXISTING_ACCOUNT_GRANTED":
      return "text-emerald-700";
    case "INVITATION_PENDING":
      return "text-amber-700";
    case "INVITATION_EXPIRED":
    case "INVITATION_FAILED":
    case "INVITATION_REVOKED":
      return "text-destructive";
    default:
      return "text-muted-foreground";
  }
}

export function AcademicsTeamWorkspace({
  members,
  options,
  loadError,
}: {
  members: AcademicsTeamMember[];
  options: StaffInviteSelectOptions;
  loadError?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [viewMember, setViewMember] = useState<AcademicsTeamMember | null>(null);
  const [editMember, setEditMember] = useState<AcademicsTeamMember | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AcademicsTeamMember | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [statusTarget, setStatusTarget] = useState<AcademicsTeamMember | null>(null);
  const [resendTarget, setResendTarget] = useState<AcademicsTeamMember | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((row) => {
      if (roleFilter !== "ALL" && row.role !== roleFilter) return false;
      if (statusFilter !== "ALL" && row.invitationLifecycleStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.campusDisplay.toLowerCase().includes(q)
      );
    });
  }, [members, query, roleFilter, statusFilter]);

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const from = (safePage - 1) * pageSize;
    return filtered.slice(from, from + pageSize);
  }, [filtered, pageSize, safePage]);

  function openEditModal(row: AcademicsTeamMember) {
    setEditMember(row);
    setEditFullName(row.fullName);
    setEditPhone(row.phone ?? "");
    setEditError(null);
  }

  function closeEditModal() {
    setEditMember(null);
    setEditFullName("");
    setEditPhone("");
    setEditError(null);
  }

  function submitEdit() {
    if (!editMember || pending) return;
    const trimmedName = editFullName.trim();
    if (trimmedName.length < 2) {
      setEditError("Enter a valid full name (at least 2 characters).");
      return;
    }
    setEditError(null);
    startTransition(async () => {
      const result = await updateAcademicsStaffMemberAction({
        userId: editMember.userId,
        fullName: trimmedName,
        phone: editPhone.trim() || null,
      });
      if (!result.ok) {
        setEditError(result.message);
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      closeEditModal();
      router.refresh();
    });
  }

  function openDeleteModal(row: AcademicsTeamMember) {
    setDeleteTarget(row);
    setDeleteReason("");
    setDeleteError(null);
  }

  function closeDeleteModal() {
    setDeleteTarget(null);
    setDeleteReason("");
    setDeleteError(null);
  }

  function confirmDelete() {
    if (!deleteTarget || pending) return;
    const trimmedReason = deleteReason.trim();
    if (trimmedReason.length < 3) {
      setDeleteError("Enter a brief reason (at least 3 characters) for audit logging.");
      return;
    }
    setDeleteError(null);
    startTransition(async () => {
      const result = await removeAcademicsStaffMemberAction({
        userId: deleteTarget.userId,
        reason: trimmedReason,
      });
      if (!result.ok) {
        setDeleteError(result.message);
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      closeDeleteModal();
      router.refresh();
    });
  }

  function toggleStatus() {
    if (!statusTarget || !statusTarget.statusAction || pending) return;
    const next = statusTarget.statusAction === "DISABLE" ? "INACTIVE" : "ACTIVE";
    startTransition(async () => {
      const result = await setAcademicsStaffStatusAction({
        userId: statusTarget.userId,
        status: next,
      });
      setStatusTarget(null);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      router.refresh();
    });
  }

  function confirmResendInvitation() {
    if (!resendTarget || pending) return;
    startTransition(async () => {
      const result = await resendAcademicsStaffInvitationAction({
        userId: resendTarget.userId,
      });
      setResendTarget(null);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      router.refresh();
    });
  }

  const statusFilterOptions = ACADEMICS_INVITATION_LIFECYCLE_STATUSES.map((value) => ({
    value,
    label: ACADEMICS_INVITATION_LIFECYCLE_LABELS[value],
  }));

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Staff Invitations</h1>
            <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
              Invite Academic Coordinators and Faculty by email, then assign programme, academic year,
              semester and section. Batch is applied automatically from the selected section.
            </p>
          </div>
          <AcademicsStaffInviteWizard options={options} />
        </div>
      </div>

      {loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3" data-error-state>
          <p className="text-sm font-semibold text-destructive">Unable to load team</p>
          <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      {!loadError ? (
        <>
          <DataTableSearch
            key={query}
            value={query}
            label="Search team"
            placeholder="Name, email or campus"
            onChange={(next) => {
              setQuery(next);
              setPage(1);
            }}
            className="max-w-md"
          />

          {filtered.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground" data-empty-state>
              {query || roleFilter !== "ALL" || statusFilter !== "ALL"
                ? "No team members match this search or filter."
                : "No team members yet. Use Add User to create an invitation."}
            </p>
          ) : null}

          {pageRows.length > 0 ? (
            <div className="issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-[var(--issm-line)] bg-white text-[12px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Name</th>
                    <th className="px-3 py-2 font-semibold">Email</th>
                    <th className="px-3 py-2 font-semibold">
                      <TableHeaderFilter
                        label="Role"
                        value={roleFilter}
                        options={[
                          {
                            value: "FACULTY_COORDINATOR",
                            label: ACADEMICS_STAFF_ROLE_LABELS.FACULTY_COORDINATOR,
                          },
                          { value: "FACULTY", label: "Faculty" },
                        ]}
                        onChange={(value) => {
                          setRoleFilter(value);
                          setPage(1);
                        }}
                      />
                    </th>
                    <th className="px-3 py-2 font-semibold">Campus</th>
                    <th className="px-3 py-2 font-semibold">Programme</th>
                    <th className="px-3 py-2 font-semibold">Semester</th>
                    <th className="px-3 py-2 font-semibold">Section</th>
                    <th className="px-3 py-2 font-semibold">
                      <TableHeaderFilter
                        label="Status"
                        value={statusFilter}
                        options={statusFilterOptions}
                        onChange={(value) => {
                          setStatusFilter(value);
                          setPage(1);
                        }}
                      />
                    </th>
                    <th className="px-3 py-2 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => {
                    const primary = row.scopes[0];
                    const effectiveStatus = effectiveAccountStatus(row);
                    const accountLabel =
                      ACADEMICS_ACCOUNT_STATUS_LABELS[effectiveStatus] ?? "Active";
                    return (
                      <tr
                        key={`${row.userId}:${row.role}`}
                        className="border-b border-[var(--issm-line)]/70"
                      >
                        <td className="px-3 py-2 font-medium">{row.fullName}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.email}</td>
                        <td className="px-3 py-2">{ACADEMICS_STAFF_ROLE_LABELS[row.role]}</td>
                        <td className="px-3 py-2">{row.campusDisplay}</td>
                        <td className="px-3 py-2">
                          {row.scopes.length > 1
                            ? `${row.scopes.length} assigned scopes`
                            : (primary?.programmeLabel ??
                              (row.role === "FACULTY" ? "Teaching Assignments" : "—"))}
                        </td>
                        <td className="px-3 py-2">{primary?.semesterLabel ?? "—"}</td>
                        <td className="px-3 py-2">{primary?.sectionLabel ?? "—"}</td>
                        <td className="px-3 py-2">
                          <div className="space-y-0.5">
                            <AdmissionsStatusBadge
                              label={accountLabel}
                              tone={accountBadgeTone(effectiveStatus)}
                            />
                            <p
                              className={`text-[12px] leading-tight ${lifecycleTextTone(row.invitationLifecycleStatus)}`}
                            >
                              {row.invitationLifecycleLabel}
                            </p>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <AcademicIconActions>
                            {row.canEdit ? (
                              <AcademicIconAction
                                label={`Edit ${row.fullName}`}
                                icon="edit"
                                data-action="EDIT"
                                data-record-id={row.userId}
                                disabled={pending}
                                onClick={() => openEditModal(row)}
                              />
                            ) : null}
                            <AcademicIconAction
                              label={`View ${row.fullName}`}
                              icon="view"
                              data-action="VIEW"
                              data-record-id={row.userId}
                              disabled={pending}
                              onClick={() => setViewMember(row)}
                            />
                            {row.canDelete ? (
                              <AcademicIconAction
                                label={`Delete ${row.fullName}`}
                                icon="delete"
                                data-action="DELETE"
                                data-record-id={row.userId}
                                disabled={pending}
                                onClick={() => openDeleteModal(row)}
                              />
                            ) : null}
                            {row.canToggleStatus && row.statusAction ? (
                              <AcademicIconAction
                                label={
                                  row.statusAction === "DISABLE"
                                    ? `Disable ${row.fullName}`
                                    : `Enable ${row.fullName}`
                                }
                                icon={row.statusAction === "DISABLE" ? "disable" : "enable"}
                                data-action={row.statusAction}
                                data-record-id={row.userId}
                                disabled={pending}
                                onClick={() => setStatusTarget(row)}
                              />
                            ) : null}
                          </AcademicIconActions>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {!loadError && filtered.length > 0 ? (
            <DataTablePagination
              page={safePage}
              totalPages={pageCount}
              total={total}
              pageSize={pageSize}
              pending={pending}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          ) : null}
        </>
      ) : null}

      {viewMember ? (
        <AcademicsLargeModal
          title={`View — ${viewMember.fullName}`}
          subtitle={ACADEMICS_STAFF_ROLE_LABELS[viewMember.role]}
          onClose={() => setViewMember(null)}
          footer={
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() => setViewMember(null)}
            >
              Close
            </Button>
          }
        >
          <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[12px] font-medium text-muted-foreground">Full name</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{viewMember.fullName}</dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted-foreground">Email</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{viewMember.email}</dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted-foreground">Phone</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {viewMember.phone?.trim() || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted-foreground">Role</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {ACADEMICS_STAFF_ROLE_LABELS[viewMember.role]}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted-foreground">Campus</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{viewMember.campusDisplay}</dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted-foreground">Account status</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {ACADEMICS_ACCOUNT_STATUS_LABELS[effectiveAccountStatus(viewMember)]}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[12px] font-medium text-muted-foreground">Invitation</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {viewMember.invitationLifecycleLabel}
                {viewMember.invitedAt
                  ? ` · Invited ${formatDisplayDateTime(viewMember.invitedAt)}`
                  : ""}
                {viewMember.acceptedAt
                  ? ` · Accepted ${formatDisplayDateTime(viewMember.acceptedAt)}`
                  : ""}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[12px] font-medium text-muted-foreground">Academic scopes</dt>
              <dd className="mt-0.5 space-y-1 font-medium text-[var(--issm-ink)]">
                {viewMember.scopes.length === 0 ? (
                  <span>—</span>
                ) : (
                  viewMember.scopes.map((scope) => (
                    <p key={scope.id}>
                      {[scope.programmeLabel, scope.semesterLabel, scope.sectionLabel]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ))
                )}
              </dd>
            </div>
          </dl>
        </AcademicsLargeModal>
      ) : null}

      {editMember ? (
        <AcademicsLargeModal
          title={`Edit — ${editMember.fullName}`}
          subtitle={ACADEMICS_STAFF_ROLE_LABELS[editMember.role]}
          onClose={closeEditModal}
          error={editError}
          footer={
            <>
              {editMember.canResendInvitation ? (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    const target = editMember;
                    closeEditModal();
                    setResendTarget(target);
                  }}
                >
                  Resend Invite
                </Button>
              ) : null}
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={closeEditModal}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={pending}
                onClick={submitEdit}
              >
                {pending ? "Saving..." : "Save changes"}
              </Button>
            </>
          }
        >
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">
                  Full name <span className="text-[var(--issm-danger)]">*</span>
                </span>
                <Input
                  value={editFullName}
                  onChange={(event) => setEditFullName(event.target.value)}
                  disabled={pending}
                  required
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Mobile number</span>
                <Input
                  value={editPhone}
                  onChange={(event) => setEditPhone(event.target.value)}
                  disabled={pending}
                  inputMode="tel"
                />
              </label>
            </div>

            <div className="space-y-2 rounded-md border border-[var(--issm-line)] px-3 py-3">
              <p>
                <span className="text-muted-foreground">Email:</span> {editMember.email}
              </p>
              <p>
                <span className="text-muted-foreground">Campus:</span> {editMember.campusDisplay}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Status:</span>
                <AdmissionsStatusBadge
                  label={
                    ACADEMICS_ACCOUNT_STATUS_LABELS[effectiveAccountStatus(editMember)] ?? "Active"
                  }
                  tone={accountBadgeTone(effectiveAccountStatus(editMember))}
                />
                <span className={lifecycleTextTone(editMember.invitationLifecycleStatus)}>
                  · {editMember.invitationLifecycleLabel}
                </span>
              </div>
              {editMember.invitedAt ? (
                <p>
                  <span className="text-muted-foreground">Latest invitation sent:</span>{" "}
                  {formatDisplayDateTime(editMember.invitedAt)}
                </p>
              ) : null}
              {editMember.acceptedAt ? (
                <p>
                  <span className="text-muted-foreground">Accepted / signed in:</span>{" "}
                  {formatDisplayDateTime(editMember.acceptedAt)}
                </p>
              ) : null}
            </div>

            {editMember.role === "FACULTY" ? (
              <p className="text-muted-foreground">
                Class and subject access is managed in Teaching Assignments.
              </p>
            ) : null}
            {editMember.scopes.length === 0 ? (
              <p className="text-muted-foreground">No programme scopes assigned yet.</p>
            ) : (
              <ul className="space-y-2">
                {editMember.scopes.map((scope) => (
                  <li
                    key={scope.id}
                    className="rounded-md border border-[var(--issm-line)] px-3 py-2"
                  >
                    <p className="font-medium">{scope.programmeLabel}</p>
                    <p className="text-muted-foreground">
                      {scope.academicYearLabel} · {scope.semesterLabel} · {scope.sectionLabel}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-muted-foreground">
              Editing details never changes passwords or resends invitations. Setup links are
              delivered by the invitation email when mail integration is enabled. Copy Setup Link is not available in this phase.
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {deleteTarget ? (
        <AcademicsLargeModal
          title={`Remove Academics access — ${deleteTarget.fullName}`}
          subtitle={deleteTarget.email}
          onClose={closeDeleteModal}
          error={deleteError}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={closeDeleteModal}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                variant="destructive"
                disabled={pending}
                onClick={confirmDelete}
              >
                {pending ? "Removing..." : "Confirm Delete"}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              Remove Academics staff access for{" "}
              <span className="font-semibold">{deleteTarget.fullName}</span> (
              {ACADEMICS_STAFF_ROLE_LABELS[deleteTarget.role]})?
            </p>
            <p className="text-muted-foreground">
              This safely removes their Academics staff role and Academics module access. Their
              shared user identity, historical academic records (attendance, timetable,
              assessments, audit trail), and any Admissions or Placements access remain preserved.
            </p>
            <label className="block">
              <span className="mb-1 block text-muted-foreground">
                Reason for removal <span className="text-[var(--issm-danger)]">*</span>
              </span>
              <Input
                value={deleteReason}
                onChange={(event) => setDeleteReason(event.target.value)}
                placeholder="e.g., Reassigned out of Academics department"
                disabled={pending}
                required
              />
            </label>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {statusTarget && statusTarget.statusAction ? (
        <AcademicConfirmDialog
          title={
            statusTarget.statusAction === "DISABLE"
              ? "Disable Academics access"
              : "Enable Academics access"
          }
          message={
            statusTarget.statusAction === "DISABLE"
              ? `Disable Academics access for ${statusTarget.fullName}? They will not be able to use Academics until re-enabled. Historical records and any Admissions or Placements access remain unaffected.`
              : `Enable Academics access for ${statusTarget.fullName}? This restores only their previously authorized Academics access.`
          }
          confirmLabel={statusTarget.statusAction === "DISABLE" ? "Disable" : "Enable"}
          destructive={statusTarget.statusAction === "DISABLE"}
          pending={pending}
          onClose={() => setStatusTarget(null)}
          onConfirm={toggleStatus}
        />
      ) : null}

      {resendTarget ? (
        <AcademicConfirmDialog
          title="Resend staff invitation"
          message={`Send a new password-setup invitation email to ${resendTarget.fullName} (${resendTarget.email})?`}
          confirmLabel="Resend Invite"
          pending={pending}
          onClose={() => setResendTarget(null)}
          onConfirm={confirmResendInvitation}
        />
      ) : null}
    </div>
  );
}
