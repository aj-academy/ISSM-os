"use client";

import type { ReactNode } from "react";
import { AdmissionsModal } from "./modal";
import { Button } from "@/components/ui/button";
import { AdmissionsLoadingButton } from "./loading-button";

/**
 * Standard confirmation dialog — destructive or neutral.
 * Keeps one primary action; cancel stays ghost/outline.
 */
export function AdmissionsConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  loading = false,
  destructive = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  loading?: boolean;
  destructive?: boolean;
  children?: ReactNode;
}) {
  return (
    <AdmissionsModal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <AdmissionsLoadingButton
            type="button"
            size="sm"
            variant={destructive ? "destructive" : "default"}
            loading={loading}
            loadingLabel="Working…"
            onClick={onConfirm}
          >
            {confirmLabel}
          </AdmissionsLoadingButton>
        </>
      }
    >
      {children}
    </AdmissionsModal>
  );
}
