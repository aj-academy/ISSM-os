"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import {
  moduleAccessLabel,
  moduleRoleLabel,
  userStatusLabel,
} from "@/lib/super-admin/role-labels";
import {
  assignModuleAdminAction,
  revokeModuleAdminAction,
} from "@/server/actions/super-admin-platform";
import type {
  ModuleAdminRow,
  PlatformUserDirectoryRow,
} from "@/server/services/global-admin/platform-access";

export function SuperAdminModuleAdminsWorkspace({
  admins,
  users,
  loadError,
}: {
  admins: ModuleAdminRow[];
  users: PlatformUserDirectoryRow[];
  loadError?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [moduleFilter, setModuleFilter] = useState<"ALL" | OsModule>("ALL");
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignModule, setAssignModule] = useState<OsModule>("ACADEMICS");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignQuery, setAssignQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ModuleAdminRow | null>(null);

  const filteredAdmins = useMemo(
    () => (moduleFilter === "ALL" ? admins : admins.filter((row) => row.module === moduleFilter)),
    [admins, moduleFilter],
  );

  const assignCandidates = useMemo(() => {
    const q = assignQuery.trim().toLowerCase();
    const existing = new Set(
      admins.filter((row) => row.module === assignModule).map((row) => row.user_id),
    );
    return users.filter((row) => {
      if (row.status !== "ACTIVE") return false;
      if (existing.has(row.id)) return false;
      if (!q) return true;
      return row.full_name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q);
    });
  }, [admins, assignModule, assignQuery, users]);

  function refresh() {
    router.refresh();
  }

  function assign() {
    if (!assignUserId) {
      setError("Select a user.");
      return;
    }
    startTransition(async () => {
      setError(null);
      const result = await assignModuleAdminAction({
        userId: assignUserId,
        module: assignModule,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setAssignOpen(false);
      setAssignUserId("");
      refresh();
    });
  }

  function revoke() {
    if (!revokeTarget) return;
    startTransition(async () => {
      setError(null);
      const result = await revokeModuleAdminAction({
        userId: revokeTarget.user_id,
        module: revokeTarget.module,
      });
      setRevokeTarget(null);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      refresh();
    });
  }

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Module</span>
          <select
            value={moduleFilter}
            onChange={(event) => setModuleFilter(event.target.value as typeof moduleFilter)}
            className="h-9 rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All modules</option>
            {OS_MODULES.map((module) => (
              <option key={module} value={module}>
                {moduleAccessLabel(module)}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" size="compact" onClick={() => setAssignOpen(true)}>
          Assign Module Admin
        </Button>
      </div>

      {filteredAdmins.length === 0 ? (
        <p className="text-sm text-muted-foreground">No module admins found for this filter.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Name</th>
                <th className="py-2 pr-3 font-medium">Email</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Module</th>
                <th className="py-2 pr-3 font-medium">Role</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredAdmins.map((row) => (
                <tr key={`${row.user_id}:${row.module}`} className="border-b border-[var(--issm-line)]/70">
                  <td className="py-2 pr-3 font-medium">{row.full_name}</td>
                  <td className="py-2 pr-3">{row.email}</td>
                  <td className="py-2 pr-3">{userStatusLabel(row.status)}</td>
                  <td className="py-2 pr-3">{moduleAccessLabel(row.module)}</td>
                  <td className="py-2 pr-3">{moduleRoleLabel(row.role)}</td>
                  <td className="py-2">
                    <SuperAdminIconActions>
                      <SuperAdminIconAction
                        label="Revoke module admin"
                        icon="deactivate"
                        data-action="REVOKE_ADMIN"
                        onClick={() => setRevokeTarget(row)}
                      />
                    </SuperAdminIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {assignOpen ? (
        <AcademicsLargeModal
          title="Assign Module Admin"
          subtitle="Grants Module Admin for one product module and ensures module access is enabled."
          size="lg"
          onClose={() => {
            setAssignOpen(false);
            setError(null);
          }}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={() => setAssignOpen(false)}
              >
                Cancel
              </Button>
              <Button type="button" size="compact" disabled={pending} onClick={assign}>
                {pending ? "Assigning..." : "Assign"}
              </Button>
            </>
          }
        >
          <div className="space-y-4 text-sm">
            <label className="block">
              <span className="mb-1 block text-muted-foreground">Module</span>
              <select
                value={assignModule}
                onChange={(event) => {
                  setAssignModule(event.target.value as OsModule);
                  setAssignUserId("");
                }}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
              >
                {OS_MODULES.map((module) => (
                  <option key={module} value={module}>
                    {moduleAccessLabel(module)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-muted-foreground">Search user</span>
              <input
                value={assignQuery}
                onChange={(event) => setAssignQuery(event.target.value)}
                placeholder="Name or email"
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-muted-foreground">User</span>
              <select
                value={assignUserId}
                onChange={(event) => setAssignUserId(event.target.value)}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
              >
                <option value="">Choose an active user</option>
                {assignCandidates.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.full_name} — {row.email}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-muted-foreground">
              Role: Module Admin for {moduleAccessLabel(assignModule)}. This does not create
              Admissions staff memberships; those remain managed inside Admissions.
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {revokeTarget ? (
        <AcademicConfirmDialog
          title="Revoke Module Admin"
          message={`Remove Module Admin for ${revokeTarget.full_name} on ${moduleAccessLabel(revokeTarget.module)}? This removes administrative access to this module. It does not delete the user.`}
          confirmLabel="Revoke Module Admin"
          destructive
          pending={pending}
          onClose={() => setRevokeTarget(null)}
          onConfirm={revoke}
        />
      ) : null}
    </div>
  );
}
