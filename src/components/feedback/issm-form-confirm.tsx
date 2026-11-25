"use client";

import { useEffect } from "react";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { handleConfirmedFormSubmit } from "@/lib/feedback/form-submit-guard";

/**
 * Confirms opted-in mutation forms before their action runs.
 * Search, login, and forms marked data-issm-confirm="off" are ignored.
 * ConfirmSubmitButton sets data-issm-confirm-bypass so it does not ask twice.
 */
export function IssmFormConfirmListener() {
  const { confirm } = useIssmConfirm();

  useEffect(() => {
    function onSubmit(event: Event) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const submitter = (event as SubmitEvent).submitter;
      void handleConfirmedFormSubmit({
        form,
        submitter,
        confirm,
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
      });
    }

    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, [confirm]);

  return null;
}
