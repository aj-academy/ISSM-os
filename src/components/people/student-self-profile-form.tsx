"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { updateOwnStudentProfileAction } from "@/server/actions/students";

export function StudentSelfProfileForm({
  initialMobile,
}: {
  initialMobile: string | null;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [result, action, pending] = useActionState(
    async (_prev: { ok: boolean; message: string } | null, formData: FormData) => {
      const next = await updateOwnStudentProfileAction(formData);
      if (next.ok) {
        toast.success("Profile updated successfully.");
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

  return (
    <form data-issm-confirm="update" action={action} className="space-y-3 rounded-md border border-[var(--issm-line)] p-3">
      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Complete your contact details</p>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Programme, semester, and section are managed by Academics Admin. Update your mobile number
        here; upload documents from Documents.
      </p>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">Mobile</span>
        <input
          name="mobile"
          defaultValue={initialMobile ?? ""}
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="tel"
        />
      </label>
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