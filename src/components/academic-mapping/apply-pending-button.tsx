"use client";

import { useActionState } from "react";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { applyPendingMappingAction, type MappingActionResult } from "@/server/actions/academic-mapping";

export function ApplyPendingButton({ rowId }: { rowId: string }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => applyPendingMappingAction(formData),
    null,
  );
  return (
    <form action={formAction}>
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
