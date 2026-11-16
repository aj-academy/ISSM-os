"use client";

import { useEffect, useRef } from "react";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { planMutationToast } from "@/lib/feedback/mutation-toast";

/**
 * Toasts once when a useActionState result arrives.
 * A new object is required for a repeated result. Null is ignored.
 */
export function useActionResultToast(
  result: { ok: boolean; message?: string | null } | null | undefined,
  options?: { success?: string; error?: string; partial?: boolean },
) {
  const toast = useAcademicToast();
  const seen = useRef<typeof result>(undefined);

  useEffect(() => {
    if (!result || seen.current === result) return;
    seen.current = result;
    const plan = planMutationToast(result, options);
    toast[plan.tone](plan.message);
  }, [result, toast, options]);
}
