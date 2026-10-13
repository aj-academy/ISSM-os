"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import Link from "next/link";
import {
  admissionsRoleOwnershipNote,
  describeModuleAccessState,
  describeOnboardingRoleChoice,
  moduleAdminOpenHref,
  moduleAdminOpenLabel,
  onboardingRolesForModule,
  type ModuleRoleSelection,
} from "@/lib/super-admin/onboarding-roles";
import { moduleAccessLabel, moduleRoleLabel } from "@/lib/super-admin/role-labels";
import type { CampusOption } from "@/lib/campus/view-context";
import { invitePlatformUserAction } from "@/server/actions/super-admin-governance";

type Step = 1 | 2 | 3 | 4;

type SuccessState = {
  message: string;
  nextSteps: string[];
  modules: OsModule[];
  moduleRoles: ModuleRoleSelection;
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
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<Step>(1);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [modules, setModules] = useState<OsModule[]>([]);
  const [moduleRoles, setModuleRoles] = useState<ModuleRoleSelection>({});
  const [campusId, setCampusId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SuccessState | null>(null);

  function reset() {
    setStep(1);
    setFullName("");
    setEmail("");
    setPhone("");
    setModules([]);
    setModuleRoles({});
    setCampusId("");
    setError(null);
    setSuccess(null);
  }

  function close() {
    reset();
    onClose();
  }

  function toggleModule(osModule: OsModule) {
    setModules((current) => {
      const next = current.includes(osModule)
        ? current.filter((item) => item !== osModule)
        : [...current, osModule];
      setModuleRoles((roles) => {
        const updated: ModuleRoleSelection = { ...roles };
        for (const code of OS_MODULES) {
          if (!next.includes(code)) delete updated[code];
        }
        return updated;
      });
      return next;
    });
  }

  function setRole(osModule: OsModule, value: string) {
    setModuleRoles((current) => {
      const next = { ...current };
      if (!value) {
        delete next[osModule];
      } else {
        next[osModule] = value as ModuleRoleSelection[OsModule];
      }
      return next;
    });
  }

  const rolePayload = useMemo(() => {
    const payload: Record<string, string> = {};
    for (const osModule of modules) {
      const role = moduleRoles[osModule];
      if (role) payload[osModule] = role;
    }
    return payload;
  }, [moduleRoles, modules]);

  const needsCampus = modules.some((osModule) => moduleRoles[osModule] === "MODULE_ADMIN");
  const selectedCampus = campuses.find((campus) => campus.id === campusId) ?? null;

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await invitePlatformUserAction({
        fullName,
        email,
        phone: phone.trim() || undefined,
        modules,
        moduleRoles: rolePayload,
        campusId: needsCampus ? campusId : undefined,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSuccess({
        message: result.data.message,
        nextSteps: result.data.nextSteps,
        modules: result.data.modules,
        moduleRoles: result.data.moduleRoles,
      });
      router.refresh();
    });
  }

  if (!open) return null;

  return (
    <AcademicsLargeModal
      title="Add / Invite user"
      subtitle={
        success
          ? "Invite complete"
          : step === 1
            ? "User details"
            : step === 2
              ? "Module access"
              : step === 3
                ? "Module Admin role"
                : "Review"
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
            {step > 1 ? (
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={() => setStep((step - 1) as Step)}
              >
                Back
              </Button>
            ) : null}
            {step < 4 ? (
              <Button
                type="button"
                size="compact"
                disabled={
                  pending ||
                  (step === 1 && (!fullName.trim() || !email.trim())) ||
                  (step === 3 && needsCampus && !campusId)
                }
                onClick={() => setStep((step + 1) as Step)}
              >
                Continue
              </Button>
            ) : (
              <Button type="button" size="compact" disabled={pending || (needsCampus && !campusId)} onClick={submit}>
                {pending ? "Sending invite..." : "Create / Invite"}
              </Button>
            )}
          </>
        )
      }
    >
      {success ? (
        <div className="space-y-4 text-sm">
          <p className="font-medium">User created successfully</p>
          <p>{success.message}</p>
          <section className="space-y-2 rounded-md border border-[var(--issm-line)] px-3 py-3">
            <h3 className="font-semibold">Configured</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                Module access:{" "}
                {success.modules.length
                  ? success.modules.map(moduleAccessLabel).join(", ")
                  : "None"}
              </li>
              <li>
                Supported module roles:{" "}
                {success.modules
                  .map((osModule) => {
                    const role = success.moduleRoles[osModule];
                    return role
                      ? `${moduleAccessLabel(osModule)} → ${moduleRoleLabel(role)}`
                      : null;
                  })
                  .filter(Boolean)
                  .join("; ") || "None assigned"}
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
          {step === 1 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Full name</span>
                <input
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                  autoComplete="name"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                  autoComplete="email"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Phone (optional)</span>
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                  autoComplete="tel"
                />
              </label>
              <p className="sm:col-span-2 text-muted-foreground">
                An invite email is sent so the user sets their own password. Passwords are never
                created or shown here.
              </p>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Grant platform module access now, or leave empty and assign later from Module Access.
              </p>
              {OS_MODULES.map((osModule) => (
                <label
                  key={osModule}
                  className="flex items-start gap-3 rounded-md border border-[var(--issm-line)] px-3 py-3"
                >
                  <input
                    type="checkbox"
                    checked={modules.includes(osModule)}
                    onChange={() => toggleModule(osModule)}
                    className="mt-1"
                  />
                  <span className="font-medium">{moduleAccessLabel(osModule)}</span>
                </label>
              ))}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Super Admin may assign Module Admin only. Faculty, Faculty Coordinator, Counsellor,
                Placement Coordinator, and Student roles are created inside each module.
              </p>
              {modules.length === 0 ? (
                <p className="text-muted-foreground">No module access selected — skip this step.</p>
              ) : (
                modules.map((osModule) => (
                  <div key={osModule} className="space-y-2 rounded-md border border-[var(--issm-line)] px-3 py-3">
                    <p className="font-medium">{moduleAccessLabel(osModule)}</p>
                    <label className="block">
                      <span className="mb-1 block text-muted-foreground">Platform grant</span>
                      <select
                        value={moduleRoles[osModule] ?? ""}
                        onChange={(event) => setRole(osModule, event.target.value)}
                        className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                      >
                        <option value="">Access only (no Module Admin)</option>
                        {onboardingRolesForModule(osModule).map((role) => (
                          <option key={role} value={role}>
                            {moduleRoleLabel(role)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {osModule === "ADMISSIONS"
                        ? admissionsRoleOwnershipNote()
                        : osModule === "ACADEMICS"
                          ? "Academics Admin configures Faculty Coordinators and Faculty inside Academics."
                          : "Placement Admin configures Placement Coordinators inside Placements."}
                    </p>
                  </div>
                ))
              )}
              {needsCampus ? (
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Campus <span className="text-[var(--issm-danger)]">*</span>
                  </span>
                  <select
                    aria-label="Campus"
                    value={campusId}
                    onChange={(event) => setCampusId(event.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                  >
                    <option value="">Select a campus</option>
                    {campuses.map((campus) => (
                      <option key={campus.id} value={campus.id}>
                        {campus.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}

          {step === 4 ? (
            <div className="space-y-4">
              <section className="space-y-1">
                <h3 className="font-semibold">User</h3>
                <p>
                  <span className="text-muted-foreground">Name:</span> {fullName.trim()}
                </p>
                <p>
                  <span className="text-muted-foreground">Email:</span> {email.trim()}
                </p>
              </section>
              <section className="space-y-1">
                <h3 className="font-semibold">Module access</h3>
                {OS_MODULES.map((osModule) => (
                  <p key={osModule}>
                    {moduleAccessLabel(osModule)}:{" "}
                    {describeModuleAccessState(modules.includes(osModule))}
                  </p>
                ))}
              </section>
              <section className="space-y-1">
                <h3 className="font-semibold">Module roles</h3>
                {OS_MODULES.map((osModule) => (
                  <p key={osModule}>
                    {moduleAccessLabel(osModule)}:{" "}
                    {modules.includes(osModule)
                      ? describeOnboardingRoleChoice(osModule, moduleRoles[osModule])
                      : "Not applicable"}
                  </p>
                ))}
              </section>
              {needsCampus ? (
                <section className="space-y-1">
                  <h3 className="font-semibold">Campus</h3>
                  <p>{selectedCampus?.name ?? "Select a campus"}</p>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </AcademicsLargeModal>
  );
}
