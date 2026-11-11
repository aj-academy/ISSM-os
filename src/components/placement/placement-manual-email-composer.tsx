"use client";

import { ManualEmailComposer } from "@/components/email/manual-email-composer";

/**
 * Placements entry for Workflow B.
 * Server enforces requirePlacementOperator() on Send/draft.
 */
export function PlacementManualEmailComposer({
  open,
  onClose,
  recordLabel,
  suggestedTo,
  studentUserId = null,
  employerId = null,
  canWriteCustom,
}: {
  open: boolean;
  onClose: () => void;
  recordLabel: string;
  suggestedTo?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  canWriteCustom: boolean;
}) {
  return (
    <ManualEmailComposer
      open={open}
      onClose={onClose}
      moduleCode="PLACEMENTS"
      recordLabel={recordLabel}
      suggestedTo={suggestedTo}
      studentUserId={studentUserId}
      employerId={employerId}
      canWriteCustom={canWriteCustom}
    />
  );
}
