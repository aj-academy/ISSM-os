"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { endAssignmentAction, type MappingActionResult } from "@/server/actions/academic-mapping";

export function EndAssignmentButton({ id }: { id: string }) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [, , formPending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => endAssignmentAction(formData),
    null,
  );
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <AcademicIconAction
        label="End assignment"
        icon="archive"
        variant="ghost"
        data-action="END_ASSIGNMENT"
        disabled={pending || formPending}
        onClick={() => setConfirmOpen(true)}
      />
      {confirmOpen ? (
        <AcademicConfirmDialog
          title="End this assignment?"
          message="The history row will be kept. The faculty mapping will no longer be active."
          confirmLabel="End assignment"
          destructive
          pending={pending}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => {
            startTransition(async () => {
              const formData = new FormData();
              formData.set("id", id);
              formData.set("effectiveTo", today);
              const result = await endAssignmentAction(formData);
              setConfirmOpen(false);
              if (result.ok) {
                toast.success("Faculty mapping removed successfully.");
                router.refresh();
              } else {
                toast.error(
                  academicFeedbackMessage(
                    result.message,
                    "Unable to remove faculty mapping. Please try again.",
                  ),
                );
              }
            });
          }}
        />
      ) : null}
    </>
  );
}
