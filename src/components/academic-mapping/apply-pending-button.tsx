"use client";

import { useActionState } from "react";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { applyPendingMappingAction, type MappingActionResult } from "@/server/actions/academic-mapping";

export function ApplyPendingButton({ rowId }: { rowId: string }) {
  const toast = useAcademicToast();
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await applyPendingMappingAction(formData);
      if (next.ok) toast.success("Faculty mapping saved successfully.");
      else toast.error(academicFeedbackMessage(next.message, "Unable to apply mapping."));
      return next;
    },
    null,
  );
  return (
    <form data-issm-confirm="save" action={formAction}>
      <input type="hidden" name="importJobRowId" value={rowId} />
      <AcademicIconAction
        type="submit"
        label="Apply pending mapping"
        icon="submit"
        disabled={pending}
      />
      {result ? <p className={`mt-1 text-xs ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p> : null}
    </form>
  );
}
