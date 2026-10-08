"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  getStaffPlacementJdPdfUrlAction,
  getStudentPlacementJdPdfUrlAction,
} from "@/server/actions/placement";

export function ViewPlacementJdPdfButton({
  driveId,
  mode,
  label = "View JD PDF",
}: {
  driveId: string;
  mode: "staff" | "student";
  label?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="compact"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const formData = new FormData();
            formData.set("driveId", driveId);
            const result =
              mode === "staff"
                ? await getStaffPlacementJdPdfUrlAction(formData)
                : await getStudentPlacementJdPdfUrlAction(formData);
            if (!result.ok || !result.url) {
              setError(result.message || "Could not open JD PDF.");
              return;
            }
            window.open(result.url, "_blank", "noopener,noreferrer");
          });
        }}
      >
        {pending ? "Opening…" : label}
      </Button>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
