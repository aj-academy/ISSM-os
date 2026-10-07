"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/dashboard/metric-card";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import {
  moduleAdminHandoffNote,
  moduleAdminOpenHref,
  moduleAdminOpenLabel,
} from "@/lib/super-admin/onboarding-roles";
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

type AssignStep = 1 | 2 | 3 | 4;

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
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignStep, setAssignStep] = useState<AssignStep>(1);
  const [assignModule, setAssignModule] = useState<OsModule>("ACADEMICS");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignQuery, setAssignQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ModuleAdminRow | null>(null);
  const [successModule, setSuccessModule] = useState<OsModule | null>(null);
  const [viewTarget, setViewTarget] = useState<ModuleAdminRow | null>(null);

  const byModule = useMemo(() => {
    const map: Record<OsModule, ModuleAdminRow[]> = {
      ACADEMICS: [],
      ADMISSIONS: [],
      PLACEMENTS: [],
    };
    for (const row of admins) {
      if (map[row.module]) map[row.module].push(row);
    }
    return map;
  }, [admins]);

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

  const selectedUser = users.find((row) => row.id === assignUserId) ?? null;

  function refresh() {
    router.refresh();
  }

  function openAssign(module?: OsModule) {
    setAssignModule(module ?? "ACADEMICS");
    setAssignUserId("");
    setAssignQuery("");
    setAssignStep(1);
    setSuccessModule(null);
    setError(null);
    setAssignOpen(true);
  }

  function closeAssign() {
    setAssignOpen(false);
    setAssignStep(1);
    setSuccessModule(null);
    setError(null);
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
      setSuccessModule(assignModule);
      setAssignStep(4);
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
      {error && !assignOpen ? <p className="text-sm text-destructive">{error}</p> : null}

      <p className="text-sm text-muted-foreground">
        Super Admin creates Module Admins only. Faculty, Faculty Coordinators, Counsellors, and
        Placement Coordinators are managed inside each module.
      </p>

      <div className="grid gap-3 lg:grid-cols-3">
        {OS_MODULES.map((osModule) => {
          const rows = byModule[osModule];
          return (
            <section
              key={osModule}
              className="space-y-3 rounded-md border border-[var(--issm-line)] bg-white p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-[var(--issm-ink)]">
                    {moduleAccessLabel(osModule)}
                  </h3>
                  <p className="text-xs text-muted-foreground">Module Admin ownership</p>
                </div>
                <MetricCard compact label="Admins" value={rows.length} />
              </div>

              {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No Module Admin assigned yet.</p>
              ) : (
                <ul className="space-y-2">
                  {rows.map((row) => (
                    <li
                      key={`${row.user_id}:${row.module}`}
                      className="rounded-md border border-[var(--issm-line)]/70 px-3 py-2 text-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">{row.full_name}</p>
                          <p className="text-muted-foreground">{row.email}</p>
                          <p className="text-xs text-muted-foreground">
                            {userStatusLabel(row.status)} · {moduleRoleLabel(row.role)}
                          </p>
                        </div>
                        <SuperAdminIconActions>
                          <SuperAdminIconAction
                            label="View module admin"
                            icon="view"
                            onClick={() => setViewTarget(row)}
                          />
                          <SuperAdminIconAction
                            label="Revoke module admin"
                            icon="deactivate"
                            data-action="REVOKE_ADMIN"
                            onClick={() => setRevokeTarget(row)}
                          />
                        </SuperAdminIconActions>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <Button type="button" size="compact" onClick={() => openAssign(osModule)}>
                Add Module Admin
              </Button>
            </section>
          );
        })}
      </div>

      {assignOpen ? (
        <AcademicsLargeModal
          title="Add Module Admin"
          subtitle={
            successModule
              ? "Assignment complete"
              : assignStep === 1
                ? "Select module"
                : assignStep === 2
                  ? "Select existing user"
                  : "Review"
          }
          size="lg"
          onClose={closeAssign}
          error={error}
          footer={
            successModule ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="compact" variant="outline" asChild>
                  <Link href={moduleAdminOpenHref(successModule)}>
                    {moduleAdminOpenLabel(successModule)}
                  </Link>
                </Button>
                <Button type="button" size="compact" onClick={closeAssign}>
                  Done
                </Button>
              </div>
            ) : (
              <>
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={pending}
                  onClick={closeAssign}
                >
                  Cancel
                </Button>
                {assignStep > 1 ? (
                  <Button
                    type="button"
                    size="compact"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setAssignStep((assignStep - 1) as AssignStep)}
                  >
                    Back
                  </Button>
                ) : null}
                {assignStep < 3 ? (
                  <Button
                    type="button"
                    size="compact"
                    disabled={pending || (assignStep === 2 && !assignUserId)}
                    onClick={() => setAssignStep((assignStep + 1) as AssignStep)}
                  >
                    Continue
                  </Button>
                ) : (
                  <Button type="button" size="compact" disabled={pending} onClick={assign}>
                    {pending ? "Assigning..." : "Create / Assign"}
                  </Button>
                )}
              </>
            )
          }
        >
          {successModule ? (
            <div className="space-y-3 text-sm">
              <p className="font-medium">Module Admin assigned successfully</p>
              <p className="text-muted-foreground">{moduleAdminHandoffNote(successModule)}</p>
              <p className="text-muted-foreground">
                This does not create Faculty, Counsellor, or Placement Coordinator roles. Those stay
                module-owned.
              </p>
            </div>
          ) : (
            <div className="space-y-4 text-sm">
              {assignStep === 1 ? (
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
              ) : null}

              {assignStep === 2 ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-muted-foreground">Search existing user</span>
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
                    To invite a new identity first, use Users / Access → Invite user, then assign
                    Module Admin here.
                  </p>
                </>
              ) : null}

              {assignStep === 3 ? (
                <div className="space-y-2">
                  <p>
                    <span className="text-muted-foreground">Module:</span>{" "}
                    {moduleAccessLabel(assignModule)}
                  </p>
                  <p>
                    <span className="text-muted-foreground">User:</span>{" "}
                    {selectedUser
                      ? `${selectedUser.full_name} (${selectedUser.email})`
                      : "Not selected"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Role:</span> Module Admin
                  </p>
                  <p>
                    <span className="text-muted-foreground">Status:</span> Active assignment
                  </p>
                  <p className="text-muted-foreground">
                    Module access will be granted if missing. Lower operational roles are not
                    created.
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </AcademicsLargeModal>
      ) : null}

      {viewTarget ? (
        <AcademicsLargeModal
          title="Module Admin"
          subtitle={moduleAccessLabel(viewTarget.module)}
          onClose={() => setViewTarget(null)}
          footer={
            <Button type="button" size="compact" onClick={() => setViewTarget(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Name:</span> {viewTarget.full_name}
            </p>
            <p>
              <span className="text-muted-foreground">Email:</span> {viewTarget.email}
            </p>
            <p>
              <span className="text-muted-foreground">Status:</span>{" "}
              {userStatusLabel(viewTarget.status)}
            </p>
            <p>
              <span className="text-muted-foreground">Role:</span>{" "}
              {moduleRoleLabel(viewTarget.role)}
            </p>
            <p className="text-muted-foreground">{moduleAdminHandoffNote(viewTarget.module)}</p>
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
