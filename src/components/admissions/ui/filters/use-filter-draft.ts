"use client";

import { useEffect, useState } from "react";

/**
 * Draft vs applied filter state. Opening the panel restores applied values.
 * Cancel discards draft; Apply commits via the caller's onApply.
 */
export function useFilterDraft<T>(applied: T, open: boolean): [T, (next: T | ((prev: T) => T)) => void] {
  const [draft, setDraft] = useState(applied);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => setDraft(applied), 0);
    return () => window.clearTimeout(id);
  }, [open, applied]);

  return [draft, setDraft];
}
