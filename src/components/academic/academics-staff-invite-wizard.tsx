"use client";

import { useMemo, useState, useTransition } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inviteAcademicsStaffAction } from "@/server/actions/academic-mapping";
import {
  ACADEMICS_STAFF_INVITE_ROLES,
  ACADEMICS_STAFF_ROLE_LABELS,
  type AcademicsStaffInviteRole,
} from "@/lib/academic/staff-invite-roles";

export type StaffInviteSelectOptions = {
  programmes: Array<{ id: string; label: string }>;
  academicYears: Array<{ id: string; label: string }>;
  batches: Array<{ id: string; label: string; programmeId: string; academicYearId: string | null }>;
  semesters: Array<{ id: string; label: string; programmeId: string; sequenceNo: number }>;
  sections: Array<{
    id: string;
    label: string;
    batchId: string;
    semesterId: string;
    academicYearId: string | null;
  }>;
};

type ScopeDraft = {
  programmeId: string;
  academicYearId: string;
  semesterId: string;
  sectionId: string;
};

type Step = 1 | 2 | 3;

const emptyScope = (): ScopeDraft => ({
  programmeId: "",
  academicYearId: "",
  semesterId: "",
  sectionId: "",
});

function selectClassName() {
  return "h-10 w-full cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50";
}

export function AcademicsStaffInviteWizard({ options }: { options: StaffInviteSelectOptions }) {
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<AcademicsStaffInviteRole | "">("");
  const [scopes, setScopes] = useState<ScopeDraft[]>([emptyScope()]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setStep(1);
    setFullName("");
    setEmail("");
    setPhone("");
    setRole("");
    setScopes([emptyScope()]);
    setFieldErrors({});
    setError(null);
  }

  function close() {
    setOpen(false);
    reset();
  }

  function yearsForProgramme(programmeId: string) {
    const yearIds = new Set(
      options.batches
        .filter((b) => b.programmeId === programmeId && b.academicYearId)
        .map((b) => b.academicYearId as string),
    );
    return options.academicYears.filter((y) => yearIds.has(y.id));
  }

  function semestersForProgramme(programmeId: string) {
    return options.semesters
      .filter((s) => s.programmeId === programmeId)
      .sort((a, b) => a.sequenceNo - b.sequenceNo);
  }

  function sectionsFor(scope: ScopeDraft) {
    if (!scope.programmeId || !scope.academicYearId || !scope.semesterId) return [];
    const batchIds = new Set(
      options.batches
        .filter(
          (b) =>
            b.programmeId === scope.programmeId && b.academicYearId === scope.academicYearId,
        )
        .map((b) => b.id),
    );
    return options.sections.filter(
      (s) => s.semesterId === scope.semesterId && batchIds.has(s.batchId),
    );
  }

  function labelOf(list: Array<{ id: string; label: string }>, id: string) {
    return list.find((row) => row.id === id)?.label ?? "—";
  }

  function validatePerson() {
    const next: Record<string, string> = {};
    if (!fullName.trim()) next.fullName = "Full name is required.";
    const normalized = email.trim().toLowerCase();
    if (!normalized) next.email = "Official email is required.";
    else if (!normalized.includes("@") || !normalized.includes(".")) {
      next.email = "Enter a valid official email.";
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  function validateAccess() {
    const next: Record<string, string> = {};
    if (!role) next.role = "Role is required.";
    scopes.forEach((scope, index) => {
      if (!scope.programmeId) next[`programme_${index}`] = "Programme is required.";
      if (!scope.academicYearId) next[`year_${index}`] = "Academic year is required.";
      if (!scope.semesterId) next[`semester_${index}`] = "Semester is required.";
      if (!scope.sectionId) next[`section_${index}`] = "Section is required.";
      const available = sectionsFor(scope);
      if (scope.sectionId && !available.some((s) => s.id === scope.sectionId)) {
        next[`section_${index}`] = "Select a section for this semester and year.";
      }
    });
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  function updateScope(index: number, patch: Partial<ScopeDraft>) {
    setScopes((prev) =>
      prev.map((scope, i) => {
        if (i !== index) return scope;
        const next = { ...scope, ...patch };
        if (patch.programmeId !== undefined) {
          next.academicYearId = "";
          next.semesterId = "";
          next.sectionId = "";
        } else if (patch.academicYearId !== undefined) {
          next.semesterId = "";
          next.sectionId = "";
        } else if (patch.semesterId !== undefined) {
          next.sectionId = "";
        }
        return next;
      }),
    );
  }

  const personValid = useMemo(
    () => fullName.trim().length >= 2 && email.trim().includes("@"),
    [email, fullName],
  );

  async function submit() {
    if (pending) return;
    if (!role || !validateAccess()) {
      setStep(2);
      return;
    }
    const accepted = await ask("SAVE", {
      title: "Invite this staff member?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    startTransition(async () => {
      setError(null);
      const result = await inviteAcademicsStaffAction({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        role,
        scopes: scopes.map((scope) => ({
          programmeId: scope.programmeId,
          academicYearId: scope.academicYearId,
          semesterId: scope.semesterId,
          sectionId: scope.sectionId,
        })),
      });
      if (!result.ok) {
        const message = academicFeedbackMessage(result.message, "Unable to invite this staff member. Please try again.");
        setError(message);
        toast.error(message);
        return;
      }
      toast.success(result.message);
      close();
      // inviteAcademicsStaffAction already revalidatePath.
    });
  }

  return (
    <>
      <Button type="button" size="compact" onClick={() => setOpen(true)}>
        Add User
      </Button>

      {open ? (
        <AcademicsLargeModal
          title="Add Academics team member"
          subtitle={
            step === 1 ? "Person" : step === 2 ? "Role & access" : "Review invitation"
          }
          size="lg"
          onClose={close}
          error={error}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" disabled={pending} onClick={close}>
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
              {step < 3 ? (
                <Button
                  type="button"
                  size="compact"
                  disabled={pending || (step === 1 && !personValid)}
                  onClick={() => {
                    if (step === 1 && !validatePerson()) return;
                    if (step === 2 && !validateAccess()) return;
                    setStep((step + 1) as Step);
                  }}
                >
                  Continue
                </Button>
              ) : (
                <Button type="button" size="compact" disabled={pending} onClick={submit} loading={pending} loadingLabel="Creating...">
                  Create Invitation
                </Button>
              )}
            </>
          }
        >
          <div className="space-y-4 text-sm">
            {step === 1 ? (
              <div className="space-y-3">
                <p className="font-medium text-[var(--issm-ink)]">Personal details</p>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Full Name <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <Input
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    autoComplete="name"
                  />
                  {fieldErrors.fullName ? (
                    <p className="mt-1 text-xs text-destructive">{fieldErrors.fullName}</p>
                  ) : null}
                </label>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Official Email <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                  />
                  {fieldErrors.email ? (
                    <p className="mt-1 text-xs text-destructive">{fieldErrors.email}</p>
                  ) : null}
                </label>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">Mobile Number (optional)</span>
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    autoComplete="tel"
                  />
                </label>
                <p className="text-muted-foreground">
                  Supabase Auth will attempt to send a password-setup invitation to this email.
                  Administrators never set passwords. Delivery depends on Auth SMTP configuration —
                  this screen does not claim the message reached the inbox.
                </p>
              </div>
            ) : null}

            {step === 2 ? (
              <div className="space-y-4">
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Role <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <select
                    value={role}
                    onChange={(event) => setRole(event.target.value as AcademicsStaffInviteRole | "")}
                    className={selectClassName()}
                  >
                    <option value="">Select role</option>
                    {ACADEMICS_STAFF_INVITE_ROLES.filter(
                      (code) => code !== "FACULTY_COORDINATOR",
                    ).map((code) => (
                      <option key={code} value={code}>
                        {ACADEMICS_STAFF_ROLE_LABELS[code]}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.role ? (
                    <p className="mt-1 text-xs text-destructive">{fieldErrors.role}</p>
                  ) : null}
                </label>

                {scopes.map((scope, index) => {
                  const years = yearsForProgramme(scope.programmeId);
                  const semesters = semestersForProgramme(scope.programmeId);
                  const sections = sectionsFor(scope);
                  return (
                    <div
                      key={`scope-${index}`}
                      className="space-y-3 rounded-md border border-[var(--issm-line)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium text-[var(--issm-ink)]">
                          Access {scopes.length > 1 ? index + 1 : ""}
                        </p>
                        {scopes.length > 1 ? (
                          <Button
                            type="button"
                            size="row"
                            variant="outline"
                            onClick={() => setScopes((prev) => prev.filter((_, i) => i !== index))}
                          >
                            Remove
                          </Button>
                        ) : null}
                      </div>
                      <label className="block">
                        <span className="mb-1 block text-muted-foreground">
                          Programme <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                        </span>
                        <select
                          value={scope.programmeId}
                          onChange={(event) =>
                            updateScope(index, { programmeId: event.target.value })
                          }
                          className={selectClassName()}
                        >
                          <option value="">Select programme</option>
                          {options.programmes.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                        {fieldErrors[`programme_${index}`] ? (
                          <p className="mt-1 text-xs text-destructive">
                            {fieldErrors[`programme_${index}`]}
                          </p>
                        ) : null}
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-muted-foreground">
                          Academic Year{" "}
                          <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                        </span>
                        <select
                          value={scope.academicYearId}
                          disabled={!scope.programmeId}
                          onChange={(event) =>
                            updateScope(index, { academicYearId: event.target.value })
                          }
                          className={selectClassName()}
                        >
                          <option value="">Select academic year</option>
                          {years.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                        {scope.programmeId && years.length === 0 ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            No academic years are available for this programme.
                          </p>
                        ) : null}
                        {fieldErrors[`year_${index}`] ? (
                          <p className="mt-1 text-xs text-destructive">
                            {fieldErrors[`year_${index}`]}
                          </p>
                        ) : null}
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-muted-foreground">
                          Semester <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                        </span>
                        <select
                          value={scope.semesterId}
                          disabled={!scope.programmeId || !scope.academicYearId}
                          onChange={(event) =>
                            updateScope(index, { semesterId: event.target.value })
                          }
                          className={selectClassName()}
                        >
                          <option value="">Select semester</option>
                          {semesters.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                        {scope.programmeId && semesters.length === 0 ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            No semesters are available for this academic year.
                          </p>
                        ) : null}
                        {fieldErrors[`semester_${index}`] ? (
                          <p className="mt-1 text-xs text-destructive">
                            {fieldErrors[`semester_${index}`]}
                          </p>
                        ) : null}
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-muted-foreground">
                          Section <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                        </span>
                        <select
                          value={scope.sectionId}
                          disabled={!scope.semesterId}
                          onChange={(event) =>
                            updateScope(index, { sectionId: event.target.value })
                          }
                          className={selectClassName()}
                        >
                          <option value="">Select section</option>
                          {sections.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                        {scope.semesterId && sections.length === 0 ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            No sections are available for this semester.
                          </p>
                        ) : null}
                        {fieldErrors[`section_${index}`] ? (
                          <p className="mt-1 text-xs text-destructive">
                            {fieldErrors[`section_${index}`]}
                          </p>
                        ) : null}
                      </label>
                    </div>
                  );
                })}

                {role === "FACULTY_COORDINATOR" ? (
                  <Button
                    type="button"
                    size="row"
                    variant="outline"
                    onClick={() => setScopes((prev) => [...prev, emptyScope()])}
                  >
                    + Add Another Scope
                  </Button>
                ) : null}

                {role === "FACULTY" ? (
                  <p className="text-muted-foreground">
                    Subject and class mapping stays in Teaching Assignments after this invitation.
                  </p>
                ) : null}
              </div>
            ) : null}

            {step === 3 ? (
              <div className="space-y-4">
                <section className="space-y-2 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] p-3">
                  <p className="font-medium">Review user</p>
                  <p>
                    <span className="text-muted-foreground">Name:</span> {fullName.trim()}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Email:</span>{" "}
                    {email.trim().toLowerCase()}
                  </p>
                  <p>Campus is assigned automatically from your campus.</p>
                  <p>
                    <span className="text-muted-foreground">Role:</span>{" "}
                    {role ? ACADEMICS_STAFF_ROLE_LABELS[role] : "—"}
                  </p>
                </section>
                <section className="space-y-2">
                  <p className="font-medium">Access</p>
                  {scopes.map((scope, index) => (
                    <div
                      key={`review-${index}`}
                      className="rounded-md border border-[var(--issm-line)] px-3 py-2"
                    >
                      <p>{labelOf(options.programmes, scope.programmeId)}</p>
                      <p className="text-muted-foreground">
                        {labelOf(options.academicYears, scope.academicYearId)} ·{" "}
                        {labelOf(
                          options.semesters.map((s) => ({ id: s.id, label: s.label })),
                          scope.semesterId,
                        )}{" "}
                        ·{" "}
                        {labelOf(
                          options.sections.map((s) => ({ id: s.id, label: s.label })),
                          scope.sectionId,
                        )}
                      </p>
                    </div>
                  ))}
                </section>
                <p className="text-muted-foreground">
                  Confirm creates the Academics grant and triggers a Supabase Auth invitation when the
                  account is new. Optional welcome mail uses the app email provider separately and is
                  never treated as Auth invite delivery proof.
                </p>
              </div>
            ) : null}
          </div>
        </AcademicsLargeModal>
      ) : null}
    </>
  );
}
