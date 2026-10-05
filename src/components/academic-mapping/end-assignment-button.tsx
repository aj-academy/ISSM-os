"use client";

import { useActionState } from "react";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { endAssignmentAction, type MappingActionResult } from "@/server/actions/academic-mapping";

export function EndAssignmentButton({ id }: { id: string }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => endAssignmentAction(formData),
    null,
  );
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm("End this assignment? The history row will be kept.")) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="effectiveTo" value={today} />
      <AcademicIconAction
        type="submit"
        label="End assignment"
        icon="archive"
        variant="ghost"
        disabled={pending}
      />
      {result && !result.ok ? <p className="text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}
