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
import { updateOwnStudentProfileAction } from "@/server/actions/students";

export function StudentSelfProfileForm({
  initialMobile,
}: {
  initialMobile: string | null;
}) {
  const toast = useAcademicToast();
  const completed = useMemo(
    () => validateProfilePhoneInput(initialMobile, { required: true }).ok,
    [initialMobile],
  );
  const [mobileDigits, setMobileDigits] = useState(() => {
    const check = validateProfilePhoneInput(initialMobile);
    return check.ok && check.displayDigits
      ? check.displayDigits
      : clampIndianMobileDigits(initialMobile ?? "");
  });

  const [result, action, pending] = useActionState(
    async (
      _prev: { ok: boolean; message: string; fieldErrors?: Record<string, string> } | null,
      formData: FormData,
    ) => {
      const next = await updateOwnStudentProfileAction(formData);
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
        <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Contact details</p>
        <p className="text-[12px] text-[var(--issm-muted)]">
          Profile is complete and locked. Programme, semester, section, register number, campus, and
          mobile changes require Academics Admin.
        </p>
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="text-muted-foreground">Mobile</dt>
            <dd className="font-medium text-[var(--issm-ink)]">{initialMobile}</dd>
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
      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Complete your contact details</p>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Enter a 10-digit Indian mobile number. Programme, semester, and section are managed by
        Academics Admin.
      </p>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Mobile (10 digits)</span>
        <input
          name="mobile"
          value={mobileDigits}
          onChange={(e) => setMobileDigits(clampIndianMobileDigits(e.target.value))}
          inputMode="numeric"
          maxLength={10}
          pattern="[6-9][0-9]{9}"
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="tel"
          required
        />
      </label>
      {result && !result.ok && result.fieldErrors?.mobile ? (
        <p className="text-sm text-destructive">{result.fieldErrors.mobile}</p>
      ) : null}
      {result ? (
        <p className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <ConfirmSubmitButton action="SAVE" pending={pending} size="compact">
        Save contact details
      </ConfirmSubmitButton>
    </form>
  );
}
