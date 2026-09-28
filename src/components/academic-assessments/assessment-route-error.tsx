"use client";

import { useEffect } from "react";
import { AssessmentErrorState } from "@/components/academic-assessments/assessment-states";
import { Button } from "@/components/ui/button";

/** Route error boundary body; never renders the raw error message or stack. */
export function AssessmentRouteError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="p-6">
      <AssessmentErrorState
        message="Something went wrong while loading assessments. Please try again."
        action={
          <Button type="button" size="compact" variant="outline" onClick={() => retry()}>
            Try again
          </Button>
        }
      />
    </div>
  );
}
