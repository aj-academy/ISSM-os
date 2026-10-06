"use client";

import { useCallback, useState } from "react";

/**
 * Tracks dirty form state and gates modal close behind a discard confirm.
 */
export function useUnsavedChangesGuard(isDirty: boolean) {
  const [discardOpen, setDiscardOpen] = useState(false);
  const [pendingClose, setPendingClose] = useState<null | (() => void)>(null);

  const beforeClose = useCallback(() => {
    if (!isDirty) return true;
    setDiscardOpen(true);
    return false;
  }, [isDirty]);

  const requestClose = useCallback(
    (close: () => void) => {
      if (!isDirty) {
        close();
        return;
      }
      setPendingClose(() => close);
      setDiscardOpen(true);
    },
    [isDirty],
  );

  const keepEditing = useCallback(() => {
    setDiscardOpen(false);
    setPendingClose(null);
  }, []);

  const discard = useCallback(() => {
    setDiscardOpen(false);
    const close = pendingClose;
    setPendingClose(null);
    close?.();
  }, [pendingClose]);

  return {
    discardOpen,
    beforeClose,
    requestClose,
    keepEditing,
    discard,
  };
}
