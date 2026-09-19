"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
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
      <Button size="row" variant="ghost" type="submit" disabled={pending}>
        {pending ? "Ending..." : "End"}
      </Button>
      {result && !result.ok ? <p className="text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}
