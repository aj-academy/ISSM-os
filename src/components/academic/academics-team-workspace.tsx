"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsStaffInviteWizard, type StaffInviteSelectOptions } from "@/components/academic/academics-staff-invite-wizard";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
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

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const from = (safePage - 1) * pageSize;
    return filtered.slice(from, from + pageSize);
  }, [filtered, pageSize, safePage]);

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
            placeholder="Name or email"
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
                        { value: "FACULTY_COORDINATOR", label: ACADEMICS_STAFF_ROLE_LABELS.FACULTY_COORDINATOR },
                        { value: "FACULTY", label: "Faculty" },
                      ]}
                      onChange={(value) => {
                        setRoleFilter(value);
                        setPage(1);
                      }}
                    />
                  </th>
                  <th className="px-3 py-2 font-semibold">Programme</th>
                  <th className="px-3 py-2 font-semibold">Semester</th>
                  <th className="px-3 py-2 font-semibold">Section</th>
                  <th className="px-3 py-2 font-semibold">
                    <TableHeaderFilter
                      label="Status"
                      value={statusFilter}
                      options={[
                        { value: "Pending Invitation", label: "Pending Invitation" },
                        { value: "Active", label: "Active" },
                        { value: "Inactive", label: "Inactive" },
                      ]}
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
                    return (
                      <tr key={`${row.userId}:${row.role}`} className="border-b border-[var(--issm-line)]/70">
                        <td className="px-3 py-2 font-medium">{row.fullName}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.email}</td>
                        <td className="px-3 py-2">{ACADEMICS_STAFF_ROLE_LABELS[row.role]}</td>
                        <td className="px-3 py-2">
                          {row.scopes.length > 1
                            ? `${row.scopes.length} assigned scopes`
                            : primary?.programmeLabel ?? (row.role === "FACULTY" ? "Teaching Assignments" : "—")}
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
                Class and subject access is managed in Teaching Assignments.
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
