"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsStaffInviteWizard, type StaffInviteSelectOptions } from "@/components/academic/academics-staff-invite-wizard";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACADEMICS_STAFF_ROLE_LABELS } from "@/lib/academic/staff-invite-roles";
import { setAcademicsStaffStatusAction } from "@/server/actions/academic-mapping";
import type { AcademicsTeamMember } from "@/types/academics-staff";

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
  const [viewMember, setViewMember] = useState<AcademicsTeamMember | null>(null);
  const [statusTarget, setStatusTarget] = useState<AcademicsTeamMember | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((row) => {
      if (roleFilter !== "ALL" && row.role !== roleFilter) return false;
      if (statusFilter !== "ALL" && row.invitationStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) || row.email.toLowerCase().includes(q)
      );
    });
  }, [members, query, roleFilter, statusFilter]);

  function toggleStatus() {
    if (!statusTarget) return;
    const next = statusTarget.accountStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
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

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Team / Staff Access</h1>
            <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
              Invite Faculty Coordinators and Faculty, then assign programme, academic year, semester
              and section. Batch is applied automatically from the selected section.
            </p>
          </div>
          <AcademicsStaffInviteWizard options={options} />
        </div>
      </div>

      {loadError ? (
        <p className="text-sm text-destructive" data-error-state>
          {loadError}
        </p>
      ) : null}

      {!loadError ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[180px] flex-1 text-sm">
              <span className="mb-1 block text-muted-foreground">Search</span>
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name or email"
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Role</span>
              <select
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
                className="h-10 cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm"
              >
                <option value="ALL">All</option>
                <option value="FACULTY_COORDINATOR">Faculty Coordinator</option>
                <option value="FACULTY">Faculty</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="h-10 cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm"
              >
                <option value="ALL">All</option>
                <option value="Pending Invitation">Pending Invitation</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </label>
          </div>

          <div className="overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--issm-line)] bg-[#f7f8fb] text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Name</th>
                  <th className="px-3 py-2 font-semibold">Email</th>
                  <th className="px-3 py-2 font-semibold">Role</th>
                  <th className="px-3 py-2 font-semibold">Programme</th>
                  <th className="px-3 py-2 font-semibold">Semester</th>
                  <th className="px-3 py-2 font-semibold">Section</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr data-empty-state>
                    <td colSpan={8} className="px-3 py-6 text-muted-foreground">
                      No team members yet. Use Add User to create an invitation.
                    </td>
                  </tr>
                ) : (
                  filtered.map((row) => {
                    const primary = row.scopes[0];
                    return (
                      <tr key={`${row.userId}:${row.role}`} className="border-b border-[var(--issm-line)]/70">
                        <td className="px-3 py-2 font-medium">{row.fullName}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.email}</td>
                        <td className="px-3 py-2">{ACADEMICS_STAFF_ROLE_LABELS[row.role]}</td>
                        <td className="px-3 py-2">
                          {row.scopes.length > 1
                            ? `${row.scopes.length} assigned scopes`
                            : primary?.programmeLabel ?? (row.role === "FACULTY" ? "Faculty Mapping" : "—")}
                        </td>
                        <td className="px-3 py-2">{primary?.semesterLabel ?? "—"}</td>
                        <td className="px-3 py-2">{primary?.sectionLabel ?? "—"}</td>
                        <td className="px-3 py-2">{row.invitationStatus}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <Button
                              type="button"
                              size="row"
                              variant="outline"
                              onClick={() => setViewMember(row)}
                            >
                              View
                            </Button>
                            <Button
                              type="button"
                              size="row"
                              variant="outline"
                              disabled={pending}
                              onClick={() => setStatusTarget(row)}
                            >
                              {row.accountStatus === "ACTIVE" ? "Deactivate" : "Activate"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {viewMember ? (
        <AcademicsLargeModal
          title={viewMember.fullName}
          subtitle={ACADEMICS_STAFF_ROLE_LABELS[viewMember.role]}
          onClose={() => setViewMember(null)}
          footer={
            <Button type="button" size="compact" onClick={() => setViewMember(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-muted-foreground">Email:</span> {viewMember.email}
            </p>
            <p>
              <span className="text-muted-foreground">Status:</span> {viewMember.invitationStatus}
            </p>
            {viewMember.role === "FACULTY" ? (
              <p className="text-muted-foreground">
                Class and subject access is managed in Faculty Mapping.
              </p>
            ) : null}
            {viewMember.scopes.length === 0 ? (
              <p className="text-muted-foreground">No programme scopes assigned yet.</p>
            ) : (
              <ul className="space-y-2">
                {viewMember.scopes.map((scope) => (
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
              Setup links are delivered by the invitation email when mail integration is enabled.
              Copy Setup Link is not available in this phase.
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {statusTarget ? (
        <AcademicConfirmDialog
          title={statusTarget.accountStatus === "ACTIVE" ? "Deactivate user" : "Activate user"}
          message={
            statusTarget.accountStatus === "ACTIVE"
              ? `Deactivate ${statusTarget.fullName}? They will lose Academics access. Historical records are kept.`
              : `Activate ${statusTarget.fullName}?`
          }
          confirmLabel={statusTarget.accountStatus === "ACTIVE" ? "Deactivate" : "Activate"}
          destructive={statusTarget.accountStatus === "ACTIVE"}
          pending={pending}
          onClose={() => setStatusTarget(null)}
          onConfirm={toggleStatus}
        />
      ) : null}
    </div>
  );
}
