"use client";

import { useRef } from "react";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import type { ConfirmActionType } from "@/lib/feedback/confirm-copy";
import { planMutationToast } from "@/lib/feedback/mutation-toast";

/**
 * Confirms one click mutation, then reports a single toast from the server result.
 * Call ask() only after local validation. Cancel returns false and does not toast.
 */
export function useGuardedMutation() {
  const { confirm } = useIssmConfirm();
  const toast = useAcademicToast();
  const gate = useRef(false);

  async function ask(
    action: ConfirmActionType,
    options?: {
      title?: string;
      message?: string;
      confirmLabel?: string;
      destructive?: boolean;
    },
  ) {
    if (gate.current) return false;
    gate.current = true;
    try {
      return await confirm({ action, ...options });
    } finally {
      gate.current = false;
    }
  }

  function report(
    result: { ok: boolean; message?: string | null } | null,
    options?: { success?: string; error?: string; partial?: boolean },
  ) {
    const plan = planMutationToast(result, options);
    toast[plan.tone](plan.message);
  }

  return { ask, report };
}
