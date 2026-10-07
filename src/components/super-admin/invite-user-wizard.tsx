"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import { invitePlatformUserAction } from "@/server/actions/super-admin-governance";

type Step = 1 | 2 | 3 | 4;

export function InviteUserWizard({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<Step>(1);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [modules, setModules] = useState<OsModule[]>([]);
  const [moduleAdminFor, setModuleAdminFor] = useState<OsModule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function reset() {
    setStep(1);
    setFullName("");
    setEmail("");
    setPhone("");
    setModules([]);
    setModuleAdminFor([]);
    setError(null);
    setSuccess(null);
  }

  function close() {
    reset();
    onClose();
  }

  function toggleModule(module: OsModule) {
    setModules((current) => {
      const next = current.includes(module)
        ? current.filter((item) => item !== module)
        : [...current, module];
      setModuleAdminFor((admins) => admins.filter((item) => next.includes(item)));
      return next;
    });
  }

  function toggleAdmin(module: OsModule) {
    if (!modules.includes(module)) return;
    setModuleAdminFor((current) =>
      current.includes(module) ? current.filter((item) => item !== module) : [...current, module],
    );
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await invitePlatformUserAction({
        fullName,
        email,
        phone: phone.trim() || undefined,
        modules,
        moduleAdminFor,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSuccess(result.data.message);
      router.refresh();
    });
  }

  if (!open) return null;

  return (
    <AcademicsLargeModal
      title="Invite user"
      subtitle={
        success
          ? "Invite complete"
          : step === 1
            ? "Basic details"
            : step === 2
              ? "Module access"
              : step === 3
                ? "Module Admin (optional)"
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
                  (step === 1 && (!fullName.trim() || !email.trim()))
                }
                onClick={() => setStep((step + 1) as Step)}
              >
                Continue
              </Button>
            ) : (
              <Button type="button" size="compact" disabled={pending} onClick={submit}>
                {pending ? "Sending invite..." : "Create / Invite"}
              </Button>
            )}
          </>
        )
      }
    >
      {success ? (
        <p className="text-sm">{success}</p>
      ) : (
        <div className="space-y-4 text-sm">
          {step === 1 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Full name</span>
                <input
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2"
                  autoComplete="name"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2"
                  autoComplete="email"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Phone (optional)</span>
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2"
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
              {OS_MODULES.map((module) => (
                <label key={module} className="flex items-start gap-3 rounded-md border border-border px-3 py-3">
                  <input
                    type="checkbox"
                    checked={modules.includes(module)}
                    onChange={() => toggleModule(module)}
                    className="mt-1"
                  />
                  <span>
                    <span className="font-medium">{moduleAccessLabel(module)}</span>
                  </span>
                </label>
              ))}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Optionally assign Module Admin for modules that already have access. Faculty, Student,
                and Admissions staff roles remain managed inside each module.
              </p>
              {modules.length === 0 ? (
                <p className="text-muted-foreground">No module access selected — skip this step.</p>
              ) : (
                modules.map((module) => (
                  <label
                    key={module}
                    className="flex items-start gap-3 rounded-md border border-border px-3 py-3"
                  >
                    <input
                      type="checkbox"
                      checked={moduleAdminFor.includes(module)}
                      onChange={() => toggleAdmin(module)}
                      className="mt-1"
                    />
                    <span>
                      Module Admin — {moduleAccessLabel(module)}
                    </span>
                  </label>
                ))
              )}
            </div>
          ) : null}

          {step === 4 ? (
            <div className="space-y-2">
              <p>
                <span className="text-muted-foreground">Name:</span> {fullName.trim()}
              </p>
              <p>
                <span className="text-muted-foreground">Email:</span> {email.trim()}
              </p>
              <p>
                <span className="text-muted-foreground">Phone:</span> {phone.trim() || "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Module access:</span>{" "}
                {modules.length ? modules.map(moduleAccessLabel).join(", ") : "None"}
              </p>
              <p>
                <span className="text-muted-foreground">Module Admin:</span>{" "}
                {moduleAdminFor.length
                  ? moduleAdminFor.map(moduleAccessLabel).join(", ")
                  : "None"}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </AcademicsLargeModal>
  );
}
