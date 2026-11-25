"use client";

import { useEffect } from "react";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { clickConfirmKind, type ClickConfirmTarget } from "@/lib/feedback/click-confirm";

function describe(control: HTMLElement): ClickConfirmTarget {
  const form = control.closest("form");
  const typeAttr = control.getAttribute("type");
  const implicitSubmit = control.tagName === "BUTTON" && !typeAttr && Boolean(form);
  const type = typeAttr ?? (implicitSubmit ? "submit" : null);
  return {
    tagName: control.tagName,
    type,
    disabled: control instanceof HTMLButtonElement && control.disabled,
    text: control.textContent,
    ariaLabel: control.getAttribute("aria-label"),
    dataAction: control.dataset.action ?? null,
    dataIssmClick: control.dataset.issmClick ?? null,
    formConfirm: type === "submit" ? (form?.dataset.issmConfirm ?? null) : null,
  };
}

/**
 * Confirms Edit controls before they open an editor, and controls marked
 * data-issm-click. Cancel leaves the screen unchanged. Opening an editor
 * does not toast.
 */
export function IssmClickConfirmListener() {
  const { confirm } = useIssmConfirm();

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const raw = event.target;
      if (!(raw instanceof Element)) return;
      const control = raw.closest("button, a, [role='button']");
      if (!(control instanceof HTMLElement)) return;
      if (control.dataset.issmClickBypass === "1") {
        delete control.dataset.issmClickBypass;
        return;
      }
      const kind = clickConfirmKind(describe(control));
      if (!kind) return;
      event.preventDefault();
      event.stopPropagation();
      if (control.dataset.issmClickLock === "1") return;
      control.dataset.issmClickLock = "1";
      void confirm({ action: kind, recordLabel: control.dataset.issmRecord }).then((accepted) => {
        delete control.dataset.issmClickLock;
        if (!accepted) return;
        control.dataset.issmClickBypass = "1";
        control.click();
        if (control.dataset.issmClickBypass === "1") delete control.dataset.issmClickBypass;
      });
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [confirm]);

  return null;
}
