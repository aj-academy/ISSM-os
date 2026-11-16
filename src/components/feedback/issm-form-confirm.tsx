"use client";

import { useEffect } from "react";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { confirmActionFromDataset } from "@/lib/feedback/form-confirm";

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
      const action = confirmActionFromDataset(form.dataset.issmConfirm);
      if (!action) return;
      if (form.dataset.issmConfirmBypass === "1") {
        delete form.dataset.issmConfirmBypass;
        return;
      }
      if (form.dataset.issmConfirmLock === "1") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!form.reportValidity()) return;

      event.preventDefault();
      event.stopPropagation();
      form.dataset.issmConfirmLock = "1";
      const submitter = (event as SubmitEvent).submitter;
      void confirm({
        action,
        recordLabel: form.dataset.issmRecord,
        consequence: form.dataset.issmConsequence,
      }).then((ok) => {
        delete form.dataset.issmConfirmLock;
        if (!ok) return;
        form.dataset.issmConfirmBypass = "1";
        if (submitter instanceof HTMLElement) {
          form.requestSubmit(submitter as HTMLButtonElement);
        } else {
          form.requestSubmit();
        }
      });
    }

    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, [confirm]);

  return null;
}
