"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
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
  moduleAdminDisplayLabel,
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
import type { CampusOption } from "@/lib/campus/view-context";
import { clearAllSoftDeskCaches } from "@/lib/academics/soft-desk-page-cache";
import { syncUserCampusMembershipsAction } from "@/server/actions/super-admin-platform";

const CAMPUS_REASSIGN_NOTE =
  "Select every campus this user may access. This changes USER ACCESS only. It does NOT transfer students or historical records.";

type AssignStep = 1 | 2 | 3;

export function SuperAdminModuleAdminsWorkspace({
  admins,
  users,
  campuses,
  loadError,
}: {
  admins: ModuleAdminRow[];
  users: PlatformUserDirectoryRow[];
  campuses: CampusOption[];
  loadError?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [manageModule, setManageModule] = useState<OsModule | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignStep, setAssignStep] = useState<AssignStep>(1);
  const [assignModule, setAssignModule] = useState<OsModule>("ACADEMICS");
  const [assignUserId, setAssignUserId] = useState("");
  const [assignCampusId, setAssignCampusId] = useState("");
  const [assignQuery, setAssignQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ModuleAdminRow | null>(null);
  const [successModule, setSuccessModule] = useState<OsModule | null>(null);
  const [viewTarget, setViewTarget] = useState<ModuleAdminRow | null>(null);
  const [reassignTarget, setReassignTarget] = useState<ModuleAdminRow | null>(null);
  const [reassignCampusIds, setReassignCampusIds] = useState<string[]>([]);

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
  const manageRows = manageModule ? byModule[manageModule] : [];

  function refresh() {
    router.refresh();
  }

  function openManage(module: OsModule) {
    setManageModule(module);
    setError(null);
  }

  function openAssign(module: OsModule) {
    setAssignModule(module);
    setAssignUserId("");
    setAssignCampusId("");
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

  async function assign() {
    if (pending) return;
    if (!assignUserId) {
      setError("Select a user.");
      return;
    }
    if (!assignCampusId) {
      setError("Campus is required for a module admin.");
      return;
    }
    const accepted = await ask("SAVE", {
      title: "Assign this module admin?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    startTransition(async () => {
      setError(null);
      const result = await assignModuleAdminAction({
        userId: assignUserId,
        module: assignModule,
        campusId: assignCampusId,
      });
      if (!result.ok) {
        const message = academicFeedbackMessage(result.message, "Unable to assign this module admin. Please try again.");
        setError(message);
        toast.error(message);
        return;
      }
      const label = moduleAdminDisplayLabel(assignModule);
      setSuccessModule(assignModule);
      setAssignStep(3);
      toast.success(`${label} created successfully.`);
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
        toast.error(result.message);
        return;
      }
      toast.success(`${moduleAdminDisplayLabel(revokeTarget.module)} removed.`);
      refresh();
    });
  }

  if (loadError) {
    return <p className="text-sm text-destructive">{loadError}</p>;
  }

  return (
    <div className="space-y-4">
      {error && !assignOpen && !manageModule ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : null}

      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3 text-sm">
        <p className="font-medium text-[var(--issm-ink)]">Module Admins manage their own teams</p>
        <p className="mt-1 text-muted-foreground">
          Assign the administrator responsible for managing each module. They can manage their module team and access.
          Super Admin creates Module Admins only. Faculty, Faculty Coordinators, Counsellors, and Placement Coordinators are managed inside each module.
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {OS_MODULES.map((osModule) => {
          const rows = byModule[osModule];
          const adminLabel = moduleAdminDisplayLabel(osModule);
          const status =
            rows.length === 0 ? "Unassigned" : rows.every((r) => r.status === "ACTIVE") ? "Active" : "Needs review";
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
                  <p className="text-xs text-muted-foreground">{adminLabel}</p>
                </div>
                <MetricCard compact label="Admins" value={rows.length} />
              </div>

              <dl className="space-y-1 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Current Module Admin(s)</dt>
                  <dd className="text-right font-medium">
                    {rows.length === 0
                      ? "None"
                      : rows.map((row) => row.full_name).join(", ")}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Status</dt>
                  <dd>{status}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Last updated</dt>
                  <dd>—</dd>
                </div>
              </dl>

              <Button type="button" size="compact" onClick={() => openManage(osModule)}>
                Manage Admins
              </Button>
            </section>
          );
        })}
      </div>

      {manageModule ? (
        <AcademicsLargeModal
          title={`${moduleAccessLabel(manageModule)} — Module Administration`}
          subtitle="Assign Module Admin only. Lower roles stay inside the module."
          size="lg"
          onClose={() => setManageModule(null)}
          error={error}
          footer={
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => setManageModule(null)}
              >
                Close
              </Button>
              <Button type="button" size="compact" onClick={() => openAssign(manageModule)}>
                Add {moduleAdminDisplayLabel(manageModule)}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Assign the administrator responsible for managing this module. They can manage their
              module team and access.
            </p>
            {manageRows.length === 0 ? (
              <p className="text-muted-foreground">No Module Admin assigned yet.</p>
            ) : (
              <ul className="space-y-2">
                {manageRows.map((row) => (
                  <li
                    key={`${row.user_id}:${row.module}`}
                    className="rounded-md border border-[var(--issm-line)]/70 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{row.full_name}</p>
                        <p className="text-muted-foreground">{row.email}</p>
                        <p className="mt-1">
                          <span className="inline-flex rounded-md bg-[var(--issm-brand-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--issm-brand-dark)]">
                            {moduleAdminDisplayLabel(row.module)}
                          </span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {userStatusLabel(row.status)}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Campus: {row.campus_name ?? "Campus Not Assigned"}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Assigned on:{" "}
                            {row.assigned_on
                              ? new Date(row.assigned_on).toISOString().slice(0, 10)
                              : "—"}
                          </span>
                        </p>
                      </div>
                      <SuperAdminIconActions>
                        <SuperAdminIconAction
                          label="View module admin"
                          icon="view"
                          onClick={() => setViewTarget(row)}
                        />
                        <SuperAdminIconAction
                          label="Change campus"
                          icon="manage"
                          onClick={() => {
                            setReassignTarget(row);
                            setReassignCampusIds(
                              row.campus_ids?.length
                                ? [...row.campus_ids]
                                : row.campus_id
                                  ? [row.campus_id]
                                  : [],
                            );
                          }}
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
            <p className="text-muted-foreground">{moduleAdminHandoffNote(manageModule)}</p>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {assignOpen ? (
        <AcademicsLargeModal
          title={
            successModule
              ? `${moduleAdminDisplayLabel(successModule)} created successfully.`
              : `Add ${moduleAdminDisplayLabel(assignModule)}`
          }
          subtitle={
            successModule
              ? "Assignment complete"
              : assignStep === 1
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
                {assignStep < 2 ? (
                  <Button
                    type="button"
                    size="compact"
                    disabled={pending || !assignUserId || !assignCampusId}
                    onClick={() => setAssignStep(2)}
                  >
                    Continue
                  </Button>
                ) : (
                  <Button type="button" size="compact" disabled={pending} onClick={assign} loading={pending} loadingLabel="Assigning...">
                    Create / Assign
                  </Button>
                )}
              </>
            )
          }
        >
          {successModule ? (
            <div className="space-y-3 text-sm">
              <p className="font-medium">
                {moduleAdminDisplayLabel(successModule)} created successfully.
              </p>
              <p className="text-muted-foreground">{moduleAdminHandoffNote(successModule)}</p>
              <p className="text-muted-foreground">
                This does not create Faculty, Counsellor, or Placement Coordinator roles. Those stay
                module-owned. Add Module Admin only from this workspace.
              </p>
            </div>
          ) : (
            <div className="space-y-4 text-sm">
              <div className="grid gap-2 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2 sm:grid-cols-2">
                <p>
                  <span className="text-muted-foreground">Module</span>
                  <br />
                  <span className="font-medium">{moduleAccessLabel(assignModule)}</span>
                </p>
                <p>
                  <span className="text-muted-foreground">Admin Role</span>
                  <br />
                  <span className="font-medium">{moduleAdminDisplayLabel(assignModule)}</span>
                </p>
              </div>

              {assignStep === 1 ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-muted-foreground">Search existing user</span>
                    <input
                      value={assignQuery}
                      onChange={(event) => setAssignQuery(event.target.value)}
                      placeholder="Name or email"
                      className="h-9 w-full cursor-text rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-muted-foreground">
                      User <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                    </span>
                    <select
                      value={assignUserId}
                      onChange={(event) => setAssignUserId(event.target.value)}
                      className="h-9 w-full cursor-pointer rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                      required
                    >
                      <option value="">Choose an active user</option>
                      {assignCandidates.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.full_name} — {row.email}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-muted-foreground">
                      Campus <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                    </span>
                    <select
                      aria-label="Campus"
                      value={assignCampusId}
                      onChange={(event) => setAssignCampusId(event.target.value)}
                      className="h-9 w-full cursor-pointer rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                      required
                    >
                      <option value="">Select a campus</option>
                      {campuses.map((campus) => (
                        <option key={campus.id} value={campus.id}>
                          {campus.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-muted-foreground">
                    To invite a new identity first, use Users → Invite user, then assign Module Admin
                    here.
                  </p>
                </>
              ) : null}

              {assignStep === 2 || assignStep === 3 ? (
                <div className="space-y-2">
                  <p>
                    <span className="text-muted-foreground">Name:</span>{" "}
                    {selectedUser?.full_name ?? "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Official Email:</span>{" "}
                    {selectedUser?.email ?? "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Module:</span>{" "}
                    {moduleAccessLabel(assignModule)}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Admin Role:</span>{" "}
                    {moduleAdminDisplayLabel(assignModule)}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Campus:</span>{" "}
                    {campuses.find((campus) => campus.id === assignCampusId)?.name ?? "Select a campus"}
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
          title={moduleAdminDisplayLabel(viewTarget.module)}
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
              <span className="text-muted-foreground">Account status:</span>{" "}
              {userStatusLabel(viewTarget.status)}
            </p>
            <p>
              <span className="text-muted-foreground">Module admin assignment:</span>{" "}
              <span className="inline-flex rounded-md bg-[var(--issm-brand-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--issm-brand-dark)]">
                {moduleAdminDisplayLabel(viewTarget.module)}
              </span>
            </p>
            <p>
              <span className="text-muted-foreground">Campus:</span>{" "}
              {viewTarget.campus_name ?? "Campus Not Assigned"}
            </p>
            <p className="text-muted-foreground">{moduleAdminHandoffNote(viewTarget.module)}</p>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {revokeTarget ? (
        <AcademicConfirmDialog
          title={`Remove ${moduleAdminDisplayLabel(revokeTarget.module)}`}
          message={`Remove ${moduleAdminDisplayLabel(revokeTarget.module)} for ${revokeTarget.full_name}? This removes administrative access to this module. It does not delete the user.`}
          confirmLabel="Revoke Module Admin"
          destructive
          pending={pending}
          onClose={() => setRevokeTarget(null)}
          onConfirm={revoke}
        />
      ) : null}

      {reassignTarget ? (
        <AcademicsLargeModal
          title="Manage campus access"
          subtitle={reassignTarget.full_name}
          onClose={() => setReassignTarget(null)}
          error={error}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setReassignTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={pending || reassignCampusIds.length === 0}
                onClick={() => {
                  void (async () => {
                    if (pending) return;
                    const accepted = await ask("UPDATE", {
                      title: "Update campus access?",
                      message: "Save the selected campus memberships for this user?",
                    });
                    if (!accepted) return;
                    startTransition(async () => {
                    const result = await syncUserCampusMembershipsAction({
                      userId: reassignTarget.user_id,
                      campusIds:
                        reassignTarget.module === "ACADEMICS" ||
                        reassignTarget.module === "PLACEMENTS"
                          ? reassignCampusIds
                          : reassignCampusIds.slice(0, 1),
                      module: reassignTarget.module,
                    });
                    if (!result.ok) {
                      const message = academicFeedbackMessage(result.message, "Unable to change campus access. Please try again.");
                      setError(message);
                      toast.error(message);
                      return;
                    }
                    setReassignTarget(null);
                    clearAllSoftDeskCaches();
                    toast.success("Campus access updated.");
                    refresh();
                  });
                  })();
                }}
              >
                Save campuses
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-muted-foreground">Current:</span>{" "}
              {reassignTarget.campus_name ?? "Campus Not Assigned"}
            </p>
            {reassignTarget.module === "ACADEMICS" || reassignTarget.module === "PLACEMENTS" ? (
              <fieldset className="space-y-2">
                <legend className="mb-1 block text-muted-foreground">Authorized campuses</legend>
                {campuses.map((campus) => {
                  const checked = reassignCampusIds.includes(campus.id);
                  return (
                    <label key={campus.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label={campus.name}
                        checked={checked}
                        onChange={() => {
                          setReassignCampusIds((prev) =>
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
            ) : (
              <label className="block">
                <span className="mb-1 block text-muted-foreground">Campus (single)</span>
                <select
                  aria-label="Campus"
                  value={reassignCampusIds[0] ?? ""}
                  onChange={(event) =>
                    setReassignCampusIds(event.target.value ? [event.target.value] : [])
                  }
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                >
                  <option value="">Select a campus</option>
                  {campuses.map((campus) => (
                    <option key={campus.id} value={campus.id}>
                      {campus.name}
                      {campus.code ? ` (${campus.code})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>
              {reassignTarget.module === "ACADEMICS" || reassignTarget.module === "PLACEMENTS"
                ? CAMPUS_REASSIGN_NOTE
                : "Admissions and mixed-module users keep a single campus. This reassigns access and does not transfer historical records."}
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
