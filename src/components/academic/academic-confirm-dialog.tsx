"use client";

import type { ReactNode } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { Button } from "@/components/ui/button";

/**
 * Academics-scoped confirmation dialog (Archive / Publish / Discard / etc.).
 * Prefer `IssmConfirmDialog` / `useIssmConfirm` for new cross-module work.
 * Kept to avoid duplicating existing Academics call sites.
 */
export function AcademicConfirmDialog({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  pending = false,
  confirmDisabled = false,
  destructive = false,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  confirmDisabled?: boolean;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <AcademicDialog
      title={title}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            size="compact"
            disabled={pending || confirmDisabled}
            className={
              destructive
                ? "bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
                : undefined
            }
            onClick={() => {
              void onConfirm();
            }}
          >
            {pending ? "Working..." : confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-[var(--issm-muted)]">{message}</p>
      {children}
    </AcademicDialog>
  );
}

/** Unsaved-changes discard confirmation. */
export function AcademicDiscardChangesDialog({
  onKeepEditing,
  onDiscard,
}: {
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  return (
    <AcademicDialog
      title="Discard unsaved changes?"
      description="You have unsaved changes. If you leave now, those changes will be lost."
      size="sm"
      onClose={onKeepEditing}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onKeepEditing}>
            Keep Editing
          </Button>
          <Button
            type="button"
            size="compact"
            className="bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
            onClick={onDiscard}
          >
            Discard Changes
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-[var(--issm-muted)]">
        You have unsaved changes. If you leave now, those changes will be lost.
      </p>
    </AcademicDialog>
  );
}
