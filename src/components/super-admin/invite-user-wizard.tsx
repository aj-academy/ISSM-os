"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import type { CampusOption } from "@/lib/campus/view-context";
import {
  canSubmitModuleAdminInvite,
  INVITE_BOTH_CAMPUSES_VALUE,
  moduleSupportsDualCampusInvite,
  resolveInviteCampus,
  resolveInviteCampusIds,
} from "@/lib/super-admin/invite-module-admin-form";
import {
  moduleAdminOpenHref,
  moduleAdminOpenLabel,
  type ModuleRoleSelection,
} from "@/lib/super-admin/onboarding-roles";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import { inviteModuleAdminAction } from "@/server/actions/super-admin-governance";

type SuccessState = {
  message: string;
  nextSteps: string[];
  modules: OsModule[];
  moduleRoles: ModuleRoleSelection;
  partial: boolean;
};

export function InviteUserWizard({
  open,
  campuses,
  onClose,
}: {
  open: boolean;
  campuses: CampusOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [module, setModule] = useState<OsModule | "">("");
  const [campusId, setCampusId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SuccessState | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Single active campus resolves automatically; multiple campuses require selection.
  // "All Campuses" reuses BOTH invitation semantics (all active institution campuses).
  const canSelectAllCampuses =
    campuses.length >= 2 && moduleSupportsDualCampusInvite(module);
  const campusResolution = useMemo(
    () => resolveInviteCampus({ campuses, selectedCampusId: campusId, module }),
    [campuses, campusId, module],
  );

  const canSubmit = canSubmitModuleAdminInvite({
    fullName,
    email,
    phone,
    module,
    campuses,
    selectedCampusId: campusId,
    pending: pending || submitted,
  });

  function reset() {
    setFullName("");
    setEmail("");
    setPhone("");
    setModule("");
    setCampusId("");
    setError(null);
    setSuccess(null);
    setSubmitted(false);
  }

  function close() {
    reset();
    onClose();
  }

  async function submit() {
    if (pending || !canSubmit || !module || !campusResolution.ok) return;
    const accepted = await ask("SAVE", {
      title: "Invite this module admin?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    setError(null);
    setSubmitted(true);
    startTransition(async () => {
      const resolvedCampusIds = resolveInviteCampusIds({
        campuses,
        selectedCampusId: campusId,
        module,
      });
      const result = await inviteModuleAdminAction({
        fullName,
        email,
        phone,
        module,
        campusId: resolvedCampusIds[0] ?? campusResolution.campusId,
        campusIds: resolvedCampusIds,
      });
      if (!result.ok) {
        setSubmitted(false);
        setError(result.message);
        report({ ok: false, message: result.message }, { error: "Unable to send this invite. Please try again." });
        return;
      }
      report(
        { ok: !result.data.partial, message: result.data.message },
        {
          partial: result.data.partial,
          success: result.data.delivery === "INVITE_SENT"
            ? "Account setup email requested."
            : "Existing activated account linked; no email needed.",
          error: "Account access saved but invitation delivery needs attention. Use Resend Invitation.",
        },
      );
      setSuccess({
        message: result.data.message,
        nextSteps: result.data.nextSteps,
        modules: result.data.modules,
        moduleRoles: result.data.moduleRoles,
        partial: result.data.partial,
      });
      router.refresh();
    });
  }

  if (!open) return null;

  return (
    <AcademicsLargeModal
      title="Invite Module Admin"
      subtitle={
        success
          ? success.partial
            ? "Invite completed with warnings"
            : "Invite complete"
          : "Create the account and send the invitation email"
      }
      onClose={close}
      error={error}
      footer={
        success ? (
          <Button type="button" size="compact" onClick={close}>
            Done
          </Button>
        ) : (
          <>
            <Button type="button" size="compact" variant="outline" onClick={close} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="button"
              size="compact"
              disabled={!canSubmit}
              onClick={submit}
              data-action="CREATE_AND_INVITE"
            >
              {pending || submitted ? "Sending invite..." : "Create & Invite"}
            </Button>
          </>
        )
      }
    >
      {success ? (
        <div className="space-y-4 text-sm">
          <p className="font-medium">
            {success.partial ? "User linked with partial module grants" : "User created successfully"}
          </p>
          <p>{success.message}</p>
          <section className="space-y-2 rounded-md border border-[var(--issm-line)] px-3 py-3">
            <h3 className="font-semibold">Configured</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                Module Admin:{" "}
                {success.modules.length
                  ? success.modules.map(moduleAccessLabel).join(", ")
                  : "None"}
              </li>
            </ul>
          </section>
          {success.nextSteps.length > 0 ? (
            <section className="space-y-2 rounded-md border border-[var(--issm-line)] px-3 py-3">
              <h3 className="font-semibold">Next steps</h3>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {success.nextSteps.map((stepText) => (
                  <li key={stepText}>{stepText}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                {success.modules
                  .filter((osModule) => success.moduleRoles[osModule] === "MODULE_ADMIN")
                  .map((osModule) => (
                    <Link
                      key={osModule}
                      href={moduleAdminOpenHref(osModule)}
                      className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
                    >
                      {moduleAdminOpenLabel(osModule)}
                    </Link>
                  ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-1 block text-muted-foreground">
                Full name <span className="text-[var(--issm-danger)]">*</span>
              </span>
              <input
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                autoComplete="name"
                required
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-muted-foreground">
                Email address <span className="text-[var(--issm-danger)]">*</span>
              </span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                autoComplete="email"
                required
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-muted-foreground">
                Mobile number <span className="text-[var(--issm-danger)]">*</span>
              </span>
              <input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                autoComplete="tel"
                inputMode="tel"
                required
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-muted-foreground">
                Assign Module Admin <span className="text-[var(--issm-danger)]">*</span>
              </span>
              <select
                aria-label="Assign Module Admin"
                value={module}
                onChange={(event) => {
                  const nextModule = (event.target.value as OsModule | "") || "";
                  setModule(nextModule);
                  if (
                    campusId === INVITE_BOTH_CAMPUSES_VALUE &&
                    !moduleSupportsDualCampusInvite(nextModule)
                  ) {
                    // Admissions and other single-campus modules cannot keep All Campuses.
                    setCampusId("");
                  }
                }}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                required
              >
                <option value="">Select a module</option>
                {OS_MODULES.map((osModule) => (
                  <option key={osModule} value={osModule}>
                    {moduleAccessLabel(osModule)}
                  </option>
                ))}
              </select>
            </label>
            {campusResolution.promptRequired ? (
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">
                  Campus <span className="text-[var(--issm-danger)]">*</span>
                </span>
                {campuses.length === 0 ? (
                  <p className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-muted-foreground">
                    No active campus is available. Add an active campus before inviting a Module
                    Admin.
                  </p>
                ) : (
                  <select
                    aria-label="Campus"
                    value={campusId}
                    onChange={(event) => setCampusId(event.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                    required
                  >
                    <option value="">Select a campus</option>
                    {canSelectAllCampuses ? (
                      <option value={INVITE_BOTH_CAMPUSES_VALUE}>All Campuses</option>
                    ) : null}
                    {campuses.map((campus) => (
                      <option key={campus.id} value={campus.id}>
                        {campus.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            ) : campuses.length === 1 ? (
              <p className="sm:col-span-2 text-muted-foreground">
                Campus: <span className="font-medium text-foreground">{campuses[0]!.name}</span>
              </p>
            ) : null}
            <p className="sm:col-span-2 text-muted-foreground">
              Create & Invite sends the configured invitation email so the user sets their own
              password. Passwords are never created or shown here. Module Admin role is assigned
              only for the selected module.
            </p>
          </div>
        </div>
      )}
    </AcademicsLargeModal>
  );
}
