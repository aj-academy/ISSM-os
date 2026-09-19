"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { applyPendingMappingAction, type MappingActionResult } from "@/server/actions/academic-mapping";

export function ApplyPendingButton({ rowId }: { rowId: string }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => applyPendingMappingAction(formData),
    null,
  );
  return (
    <form action={formAction}>
      <input type="hidden" name="importJobRowId" value={rowId} />
      <Button size="row" type="submit" disabled={pending}>
        {pending ? "Applying..." : "Apply pending mapping"}
      </Button>
      {result ? <p className={`mt-1 text-xs ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p> : null}
    </form>
  );
}
