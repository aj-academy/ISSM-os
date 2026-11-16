"use client";

import { useActionState, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { updateOwnFacultyProfileAction } from "@/server/actions/faculty";

export function FacultySelfProfileForm({
  initialFullName,
  initialPhone,
}: {
  initialFullName: string;
  initialPhone: string | null;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [result, action, pending] = useActionState(
    async (
      _prev: { ok: boolean; message: string; fieldErrors?: Record<string, string> } | null,
      formData: FormData,
    ) => {
      const next = await updateOwnFacultyProfileAction(formData);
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
    <form
      ref={formRef}
      action={action}
      className="space-y-3 rounded-md border border-[var(--issm-line)] p-3"
    >
      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Edit personal information</p>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Employee ID, official email, department, designation, and employment status are managed by
        your institution. Update your display name and contact phone here.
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
        <span className="mb-1 block text-muted-foreground">Contact phone</span>
        <input
          name="phone"
          defaultValue={initialPhone ?? ""}
          className="h-9 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          autoComplete="tel"
        />
        {result?.fieldErrors?.phone ? (
          <span className="mt-1 block text-sm text-destructive">{result.fieldErrors.phone}</span>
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
