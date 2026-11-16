"use client";

import { useEffect, useRef } from "react";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { takeActionResultToast } from "@/lib/feedback/action-result-toast";

/**
 * Toasts once when a useActionState result is a verified server result.
 * The initial render is ignored. The same result object does not toast again.
 * A missing or non-result value is not treated as success.
 */
export function useActionResultToast(
  result: { ok: boolean; message?: string | null } | null | undefined,
  options?: { success?: string; error?: string; partial?: boolean },
) {
  const toast = useAcademicToast();
  const seen = useRef<unknown>(undefined);
  const initialPending = useRef(true);

  useEffect(() => {
    const next = takeActionResultToast({
      result,
      seen: seen.current,
      initialPending: initialPending.current,
      options,
    });
    seen.current = next.seen;
    initialPending.current = next.initialPending;
    if (!next.plan) return;
    toast[next.plan.tone](next.plan.message);
  }, [result, toast, options]);
}
