"use client";

import { useEffect } from "react";

/**
 * Browser leave warning for unsaved work when server draft store is unavailable
 * or for forms that still use explicit Save draft.
 * Does not persist data — pairs with useFormDraft when enabled.
 */
export function useDirtyNavigationGuard(isDirty: boolean) {
  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!isDirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);
}
