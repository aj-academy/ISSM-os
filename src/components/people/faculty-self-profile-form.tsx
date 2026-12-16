"use client";

import { useActionState, useMemo, useState } from "react";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import {
  clampIndianMobileDigits,
  validateProfilePhoneInput,
} from "@/lib/academic/profile-phone";
import { updateOwnFacultyProfileAction } from "@/server/actions/faculty";

function hasCompletedCore(input: {
  fullName: string;
  phone: string | null;
}): boolean {
  return (
    Boolean(input.fullName.trim().length >= 2) &&
    validateProfilePhoneInput(input.phone, { required: true }).ok
  );
}

export function FacultySelfProfileForm({
  initialFullName,
  initialPhone,
  initialAlternatePhone,
  initialPersonalEmail,
  initialAddress,
  initialQualifications,
  initialSpecialization,
}: {
  initialFullName: string;
  initialPhone: string | null;
  initialAlternatePhone?: string | null;
  initialPersonalEmail?: string | null;
  initialAddress?: string | null;
  initialQualifications?: string | null;
  initialSpecialization?: string | null;
}) {
  const toast = useAcademicToast();
  const completed = useMemo(
    () => hasCompletedCore({ fullName: initialFullName, phone: initialPhone }),
    [initialFullName, initialPhone],
  );
  const [phoneDigits, setPhoneDigits] = useState(() => {
    const check = validateProfilePhoneInput(initialPhone);
    return check.ok && check.displayDigits
      ? check.displayDigits
      : clampIndianMobileDigits(initialPhone ?? "");
  });
  const [alternateDigits, setAlternateDigits] = useState(() => {
    const check = validateProfilePhoneInput(initialAlternatePhone);
    return check.ok && check.displayDigits
      ? check.displayDigits
      : clampIndianMobileDigits(initialAlternatePhone ?? "");
  });

  const [result, action, pending] = useActionState(
    async (
      _prev: { ok: boolean; message: string; fieldErrors?: Record<string, string> } | null,
      formData: FormData,
    ) => {
      const next = await updateOwnFacultyProfileAction(formData);
      if (next.ok) {
        toast.success("Profile updated successfully.");
      } else {
        toast.error(
          academicFeedbackMessage(next.message, "Unable to save changes. Please try again."),
        );
      }
      return next;
    },
    null,
  );

  if (completed) {
    return (
      <div className="space-y-3 rounded-md border border-[var(--issm-line)] p-3" data-profile-state="locked">
        <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Personal information</p>
        <p className="text-[12px] text-[var(--issm-muted)]">
          Profile is complete and locked. Employee ID, official email, department, designation, and
          contact corrections require Academics Admin.
        </p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Display name</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialFullName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Contact phone</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialPhone || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Alternate phone</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialAlternatePhone || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Personal email</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialPersonalEmail || "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Address</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialAddress || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Qualifications</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialQualifications || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Specialization</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialSpecialization || "—"}</dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <form
      data-issm-confirm="update"
      data-profile-state="incomplete"
      action={action}
      className="space-y-3 rounded-md border border-[var(--issm-line)] p-3"
    >
      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Complete personal information</p>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Employee ID, official email, department, designation, and employment status are managed by
        your institution. Use a 10-digit Indian mobile number for contact phone.
      </p>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Display name</span>
        <input
          name="fullName"
          defaultValue={initialFullName}
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="name"
          required
        />
        {result?.fieldErrors?.fullName ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.fullName}</span>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Contact phone (10 digits)</span>
        <input
          name="phone"
          value={phoneDigits}
          onChange={(e) => setPhoneDigits(clampIndianMobileDigits(e.target.value))}
          inputMode="numeric"
          maxLength={10}
          pattern="[6-9][0-9]{9}"
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="tel"
          required
        />
        {result?.fieldErrors?.phone ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.phone}</span>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Alternate phone (optional)</span>
        <input
          name="alternatePhone"
          value={alternateDigits}
          onChange={(e) => setAlternateDigits(clampIndianMobileDigits(e.target.value))}
          inputMode="numeric"
          maxLength={10}
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="tel"
        />
        {result?.fieldErrors?.alternatePhone ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.alternatePhone}</span>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Personal email (optional)</span>
        <input
          name="personalEmail"
          type="email"
          defaultValue={initialPersonalEmail ?? ""}
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="email"
        />
        {result?.fieldErrors?.personalEmail ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.personalEmail}</span>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Address (optional)</span>
        <textarea
          name="address"
          defaultValue={initialAddress ?? ""}
          rows={2}
          className="w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm"
        />
        {result?.fieldErrors?.address ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.address}</span>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Qualifications (optional)</span>
        <textarea
          name="qualifications"
          defaultValue={initialQualifications ?? ""}
          rows={2}
          className="w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm"
        />
        {result?.fieldErrors?.qualifications ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.qualifications}</span>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Specialization (optional)</span>
        <input
          name="specialization"
          defaultValue={initialSpecialization ?? ""}
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
        />
        {result?.fieldErrors?.specialization ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.specialization}</span>
        ) : null}
      </label>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <ConfirmSubmitButton action="SAVE" pending={pending} size="compact">
        Save changes
      </ConfirmSubmitButton>
    </form>
  );
}
