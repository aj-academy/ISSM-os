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

type Step = 1 | 2 | 3 | 4 | 5;
type RoleIntent = "access-only" | "module-admin";

type SuccessState = {
  message: string;
  nextSteps: string[];
  modules: OsModule[];
  moduleRoles: ModuleRoleSelection;
  partial: boolean;
};

const STEP_LABELS: Record<Step, string> = {
  1: "Personal details",
  2: "Role",
  3: "Campus",
  4: "Module access",
  5: "Review & invite",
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
  const [roleIntent, setRoleIntent] = useState<RoleIntent>("access-only");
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
    setRoleIntent("access-only");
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
          else if (roleIntent === "module-admin") updated[code] = "MODULE_ADMIN";
          else delete updated[code];
        }
        return updated;
      });
      return next;
    });
  }

  function setRole(osModule: OsModule, value: string) {
    setModuleRoles((current) => {
      const next = { ...current };
      if (!value) delete next[osModule];
      else next[osModule] = value as ModuleRoleSelection[OsModule];
      return next;
    });
  }

  const rolePayload = useMemo(() => {
    const payload: Record<string, string> = {};
    for (const osModule of modules) {
      if (roleIntent === "module-admin") {
        payload[osModule] = moduleRoles[osModule] || "MODULE_ADMIN";
      } else {
        const role = moduleRoles[osModule];
        if (role) payload[osModule] = role;
      }
    }
    return payload;
  }, [moduleRoles, modules, roleIntent]);

  const needsCampus = roleIntent === "module-admin" && modules.length > 0;
  const selectedCampus = campuses.find((campus) => campus.id === campusId) ?? null;

  function canContinue(current: Step): boolean {
    if (current === 1) return Boolean(fullName.trim() && email.trim());
    if (current === 2) return Boolean(roleIntent);
    if (current === 3) return !needsCampus || Boolean(campusId);
    if (current === 4) return true;
    return true;
  }

  function goNext() {
    if (step === 2 && roleIntent === "access-only") {
      setCampusId("");
    }
    if (step === 2 && roleIntent === "module-admin") {
      setModuleRoles((current) => {
        const next = { ...current };
        for (const osModule of modules) next[osModule] = "MODULE_ADMIN";
        return next;
      });
    }
    if (step < 5) setStep((step + 1) as Step);
  }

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
        partial: result.data.partial,
      });
      router.refresh();
    });
  }

  if (!open) return null;

  return (
    <AcademicsLargeModal
      title="Invite user"
      subtitle={success ? (success.partial ? "Invite completed with warnings" : "Invite complete") : STEP_LABELS[step]}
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
            {step < 5 ? (
              <Button type="button" size="compact" disabled={pending || !canContinue(step)} onClick={goNext}>
                Continue
              </Button>
            ) : (
              <Button
                type="button"
                size="compact"
                disabled={pending || (needsCampus && !campusId)}
                onClick={submit}
              >
                {pending ? "Sending invite..." : "Create / Invite"}
              </Button>
            )}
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
                Module access:{" "}
                {success.modules.length ? success.modules.map(moduleAccessLabel).join(", ") : "None"}
              </li>
              <li>
                Supported module roles:{" "}
                {success.modules
                  .map((osModule) => {
                    const role = success.moduleRoles[osModule];
                    return role ? `${moduleAccessLabel(osModule)} → ${moduleRoleLabel(role)}` : null;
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
          <ol className="flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {([1, 2, 3, 4, 5] as Step[]).map((item) => (
              <li
                key={item}
                className={
                  item === step
                    ? "rounded-full bg-[var(--issm-brand-dark)] px-2 py-0.5 text-white"
                    : "rounded-full bg-secondary/60 px-2 py-0.5"
                }
              >
                {item}. {STEP_LABELS[item]}
              </li>
            ))}
          </ol>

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
                <span className="mb-1 block text-muted-foreground">Mobile (optional)</span>
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                  autoComplete="tel"
                />
              </label>
              <p className="sm:col-span-2 text-muted-foreground">
                An invite email is sent so the user sets their own password. Passwords are never created
                or shown here.
              </p>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Super Admin onboarding assigns Module Admin or module access only. Faculty, Faculty
                Coordinator, Counsellor, Placement Coordinator, and Student roles are created inside each
                module.
              </p>
              <label className="flex items-start gap-3 rounded-md border border-[var(--issm-line)] px-3 py-3">
                <input
                  type="radio"
                  name="role-intent"
                  checked={roleIntent === "access-only"}
                  onChange={() => setRoleIntent("access-only")}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">Module access only</span>
                  <span className="mt-1 block text-muted-foreground">
                    Grant entry to one or more modules. Lower roles stay module-owned.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-md border border-[var(--issm-line)] px-3 py-3">
                <input
                  type="radio"
                  name="role-intent"
                  checked={roleIntent === "module-admin"}
                  onChange={() => setRoleIntent("module-admin")}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">Module Admin</span>
                  <span className="mt-1 block text-muted-foreground">
                    Assign Module Admin for selected modules. Requires an active campus.
                  </span>
                </span>
              </label>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-3">
              {needsCampus ? (
                <>
                  <p className="text-muted-foreground">
                    Choose the operational campus for Module Admin assignment. Options come from the
                    active campus master.
                  </p>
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
                </>
              ) : (
                <p className="text-muted-foreground">
                  Campus is not required for module-access-only invites. Continue to choose modules.
                </p>
              )}
            </div>
          ) : null}

          {step === 4 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Select which modules this person receives. Access is granted through validated server
                operations.
              </p>
              {OS_MODULES.map((osModule) => (
                <div key={osModule} className="space-y-2 rounded-md border border-[var(--issm-line)] px-3 py-3">
                  <label className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={modules.includes(osModule)}
                      onChange={() => toggleModule(osModule)}
                      className="mt-1"
                    />
                    <span>
                      <span className="font-medium">{moduleAccessLabel(osModule)}</span>
                    </span>
                  </label>
                  {modules.includes(osModule) && roleIntent === "module-admin" ? (
                    <label className="block pl-7">
                      <span className="mb-1 block text-muted-foreground">Module role</span>
                      <select
                        value={moduleRoles[osModule] ?? "MODULE_ADMIN"}
                        onChange={(event) => setRole(osModule, event.target.value)}
                        className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                      >
                        {onboardingRolesForModule(osModule).map((role) => (
                          <option key={role} value={role}>
                            {moduleRoleLabel(role)}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {osModule === "ADMISSIONS"
                          ? admissionsRoleOwnershipNote()
                          : osModule === "ACADEMICS"
                            ? "Academics Admin configures Faculty Coordinators and Faculty inside Academics."
                            : "Placement Admin configures Placement Coordinators inside Placements."}
                      </p>
                    </label>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {step === 5 ? (
            <div className="space-y-4">
              <section className="space-y-1">
                <h3 className="font-semibold">Personal details</h3>
                <p>
                  <span className="text-muted-foreground">Name:</span> {fullName.trim()}
                </p>
                <p>
                  <span className="text-muted-foreground">Email:</span> {email.trim()}
                </p>
                <p>
                  <span className="text-muted-foreground">Mobile:</span> {phone.trim() || "—"}
                </p>
              </section>
              <section className="space-y-1">
                <h3 className="font-semibold">Role</h3>
                <p>
                  {roleIntent === "module-admin" ? "Module Admin" : "Module access only"}
                </p>
              </section>
              <section className="space-y-1">
                <h3 className="font-semibold">Campus</h3>
                <p>{needsCampus ? selectedCampus?.name ?? "Select a campus" : "Not required"}</p>
              </section>
              <section className="space-y-1">
                <h3 className="font-semibold">Modules</h3>
                {OS_MODULES.map((osModule) => (
                  <p key={osModule}>
                    {moduleAccessLabel(osModule)}:{" "}
                    {describeModuleAccessState(modules.includes(osModule))}
                    {modules.includes(osModule)
                      ? ` · ${describeOnboardingRoleChoice(
                          osModule,
                          roleIntent === "module-admin"
                            ? moduleRoles[osModule] || "MODULE_ADMIN"
                            : moduleRoles[osModule],
                        )}`
                      : ""}
                  </p>
                ))}
              </section>
            </div>
          ) : null}
        </div>
      )}
    </AcademicsLargeModal>
  );
}
