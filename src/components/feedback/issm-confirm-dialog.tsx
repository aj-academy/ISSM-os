"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  confirmButtonLabelFor,
  confirmMessageFor,
  confirmTitleFor,
  isDestructiveConfirmAction,
  type ConfirmActionType,
} from "@/lib/feedback/confirm-copy";
import { cn } from "@/lib/utils";

/**
 * Global ISSM confirmation dialog (native `<dialog>`).
 * Escape / Cancel close without mutating. Confirm never auto-fires.
 */
export function IssmConfirmDialog({
  open,
  action = "CUSTOM",
  title,
  message,
  description,
  recordLabel,
  consequence,
  confirmLabel,
  cancelLabel = "Cancel",
  pending = false,
  destructive,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  action?: ConfirmActionType;
  title?: string;
  message?: string;
  description?: string;
  recordLabel?: string;
  consequence?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const danger = destructive ?? isDestructiveConfirmAction(action);
  const resolvedTitle = confirmTitleFor(action, title);
  const resolvedMessage =
    message?.trim() ||
    confirmMessageFor(action, {
      customMessage: description,
      recordLabel,
      consequence,
    });
  const resolvedConfirm = confirmButtonLabelFor(action, confirmLabel);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    function onClose() {
      if (pending) {
        el?.showModal();
        return;
      }
      onCancel();
    }
    el.addEventListener("close", onClose);
    return () => el.removeEventListener("close", onClose);
  }, [onCancel, pending]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className={cn(
        "fixed left-1/2 top-1/2 z-[90] m-0 w-[min(100vw-1.5rem,440px)] -translate-x-1/2 -translate-y-1/2",
        "rounded-lg border border-[var(--issm-line)] bg-white p-0 shadow-lg open:flex open:flex-col",
        "backdrop:bg-black/40",
      )}
      onCancel={(event) => {
        if (pending) {
          event.preventDefault();
          return;
        }
        onCancel();
      }}
    >
      <div className="border-b border-[var(--issm-line)] px-4 py-3">
        <h2 id={titleId} className="text-[15px] font-semibold text-[var(--issm-ink)]">
          {resolvedTitle}
        </h2>
      </div>
      <div id={descriptionId} className="space-y-2 px-4 py-3">
        <p className="text-[13px] text-[var(--issm-muted)]">{resolvedMessage}</p>
        {children}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] px-4 py-3">
        <Button
          type="button"
          size="compact"
          variant="outline"
          onClick={onCancel}
          disabled={pending}
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          size="compact"
          disabled={pending}
          className={
            danger
              ? "bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
              : undefined
          }
          onClick={() => {
            void onConfirm();
          }}
        >
          {pending ? "Working..." : resolvedConfirm}
        </Button>
      </div>
    </dialog>
  );
}
