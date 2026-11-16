"use client";

import { ManualEmailComposer } from "@/components/email/manual-email-composer";

/**
 * Academics entry for Workflow B.
 * Server enforces requireModule('ACADEMICS') + staff capability on Send/draft.
 */
export function AcademicManualEmailComposer({
  open,
  onClose,
  recordLabel,
  suggestedTo,
  studentUserId = null,
  canWriteCustom,
}: {
  open: boolean;
  onClose: () => void;
  recordLabel: string;
  suggestedTo?: string | null;
  studentUserId?: string | null;
  canWriteCustom: boolean;
}) {
  return (
    <ManualEmailComposer
      open={open}
      onClose={onClose}
      moduleCode="ACADEMICS"
      recordLabel={recordLabel}
      suggestedTo={suggestedTo}
      studentUserId={studentUserId}
      canWriteCustom={canWriteCustom}
    />
  );
}
