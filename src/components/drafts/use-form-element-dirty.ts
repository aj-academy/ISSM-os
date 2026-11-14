"use client";

import { useCallback, useState } from "react";
import { useDirtyNavigationGuard } from "@/components/drafts/use-dirty-navigation-guard";

/**
 * Lightweight dirty tracking for native forms without rewriting every field.
 * Does not persist — pairs with useFormDraft when server store is enabled.
 */
export function useFormElementDirty(enabled = true) {
  const [dirty, setDirty] = useState(false);
  useDirtyNavigationGuard(enabled && dirty);

  const markDirty = useCallback(() => {
    if (!enabled) return;
    setDirty(true);
  }, [enabled]);

  const clearDirty = useCallback(() => setDirty(false), []);

  const formProps = {
    onInput: markDirty,
    onChange: markDirty,
  } as const;

  return { dirty, markDirty, clearDirty, formProps };
}
