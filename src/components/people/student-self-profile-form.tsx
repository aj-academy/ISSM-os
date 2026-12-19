"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  clampIndianMobileDigits,
  validateProfilePhoneInput,
} from "@/lib/academic/profile-phone";
import { updateOwnStudentProfileAction } from "@/server/actions/students";

function toDigits(raw: string | null | undefined): string {
  const check = validateProfilePhoneInput(raw);
  return check.ok && check.displayDigits
    ? check.displayDigits
    : clampIndianMobileDigits(raw ?? "");
}

export function StudentSelfProfileForm({
  initialMobile,
}: {
  initialMobile: string | null;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [savedMobile, setSavedMobile] = useState(initialMobile ?? "");
  const [editing, setEditing] = useState(false);
  const [mobileDigits, setMobileDigits] = useState(() => toDigits(initialMobile));
  const [clientError, setClientError] = useState<string | null>(null);

  function startEdit() {
    setMobileDigits(toDigits(savedMobile));
    setClientError(null);
    setEditing(true);
  }

  function cancelEdit() {
    setClientError(null);
    setEditing(false);
  }

  const [result, action, pending] = useActionState(
    async (
      _prev: { ok: boolean; message: string; fieldErrors?: Record<string, string> } | null,
      formData: FormData,
    ) => {
      const check = validateProfilePhoneInput(String(formData.get("mobile") ?? ""), {
        required: true,
        fieldLabel: "Mobile number",
      });
      if (!check.ok) {
        setClientError(check.message);
        return { ok: false, message: check.message, fieldErrors: { mobile: check.message } };
      }
      setClientError(null);

      const next = await updateOwnStudentProfileAction(formData);
      if (next.ok) {
        setSavedMobile(check.value ?? mobileDigits);
        setEditing(false);
        toast.success("Contact details updated.");
        router.refresh();
      } else {
        toast.error(
          academicFeedbackMessage(next.message, "Unable to save changes. Please try again."),
        );
      }
      return next;
    },
    null,
  );

  const mobileError = clientError ?? result?.fieldErrors?.mobile ?? null;

  return (
    <Card data-profile-state={editing ? "editing" : "ready"}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-[var(--issm-line)] p-4">
        <div>
          <CardTitle className="text-[15px] font-semibold text-[var(--issm-ink)]">
            Contact Details
          </CardTitle>
          <p className="mt-0.5 text-[12px] text-[var(--issm-muted)]">
            Keep your 10-digit Indian mobile number up to date. Register number, official email,
            programme, semester, section, and campus are managed by Academics Admin.
          </p>
        </div>
        {!editing ? (
          <Button
            type="button"
            size="compact"
            variant="outline"
            data-profile-action="edit"
            onClick={startEdit}
          >
            <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Edit Contact
          </Button>
        ) : (
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending}
            data-profile-action="cancel"
            onClick={cancelEdit}
          >
            <X className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Cancel
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-4">
        {!editing ? (
          <dl className="grid gap-4 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Mobile number</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{savedMobile || "—"}</dd>
            </div>
          </dl>
        ) : (
          <form data-issm-confirm="update" action={action} className="space-y-4">
            <label className="block max-w-md text-[13px]">
              <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                Mobile number (10-digit Indian mobile)
              </span>
              <input
                name="mobile"
                value={mobileDigits}
                onChange={(e) => setMobileDigits(clampIndianMobileDigits(e.target.value))}
                inputMode="numeric"
                maxLength={10}
                pattern="[6-9][0-9]{9}"
                placeholder="9876543210"
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                autoComplete="tel"
                required
              />
              {mobileError ? (
                <span className="mt-1 block text-[12px] text-destructive">{mobileError}</span>
              ) : null}
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] pt-3">
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={cancelEdit}
              >
                Cancel
              </Button>
              <ConfirmSubmitButton action="SAVE" pending={pending} size="compact">
                Save Changes
              </ConfirmSubmitButton>
            </div>
          </form>
        )}

        {!editing && result?.ok ? (
          <p role="status" className="mt-3 text-[13px] font-medium text-emerald-700">
            {result.message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
