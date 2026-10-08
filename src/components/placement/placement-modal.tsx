"use client";

import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PlacementActionResult } from "@/server/actions/placement";

/**
 * Placement-owned modal pattern (P1–P7 modal/popup UX standard).
 *
 * Built on the native <dialog> element so the browser provides dialog
 * semantics, aria-modal behaviour, focus trapping, Escape handling, top-layer
 * rendering (zero layout shift for the page behind), and focus return to the
 * triggering control on close. Backdrop click intentionally does NOT close a
 * form dialog — Cancel, Close, and Escape are the explicit exit paths.
 *
 * Mount the component to open it; unmount to close. Form dialogs stay open on
 * failed mutations so entered values and the error remain visible.
 */

const MODAL_SIZE = {
  /** Confirmations and very small forms (~440px). */
  sm: "sm:max-w-[440px]",
  /** Standard focused forms (~600px). */
  md: "sm:max-w-[600px]",
  /** Large two-column forms (~760px). */
  lg: "sm:max-w-[760px]",
  /** Wide selection workspaces (~1080px). */
  xl: "sm:max-w-[1080px]",
} as const;

export type PlacementModalSize = keyof typeof MODAL_SIZE;

export function PlacementModal({
  title,
  description,
  size = "md",
  contained = false,
  onClose,
  beforeClose,
  children,
}: {
  title: string;
  description?: string;
  size?: PlacementModalSize;
  contained?: boolean;
  onClose: () => void;
  beforeClose?: () => boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  function requestClose() {
    if (beforeClose && !beforeClose()) return;
    ref.current?.close();
  }

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      el.showModal();
    }
    // Intentionally no cleanup close(): React Strict Mode re-runs effects in
    // development, and a cleanup close() queues a `close` event that would
    // fire onClose and unmount the dialog right after it opens. Unmounting an
    // open <dialog> removes it from the top layer without firing events.
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      onCancel={(event) => {
        if (beforeClose && !beforeClose()) event.preventDefault();
      }}
      className={cn(
        "m-auto w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] whitespace-normal rounded-[20px] border border-[#E5E7EB] bg-white p-0 text-[var(--issm-navy)] shadow-[0_16px_40px_rgba(16,42,67,0.12)]",
        contained ? "overflow-hidden" : "overflow-x-hidden overflow-y-auto scrollbar-hidden",
        "backdrop:bg-[rgba(16,42,67,0.35)]",
        MODAL_SIZE[size],
      )}
    >
      <div className={contained ? "flex max-h-[calc(100dvh-2rem)] flex-col" : "flex flex-col"}>
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-1 pt-5">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 id={titleId} className="whitespace-normal text-lg font-semibold leading-snug">
              {title}
            </h2>
            {description ? (
              <p
                id={descriptionId}
                className="whitespace-normal break-words text-sm leading-relaxed text-[var(--issm-muted)] [overflow:visible] [text-overflow:unset]"
              >
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={requestClose}
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-[var(--issm-muted)] transition-colors hover:bg-accent hover:text-[var(--issm-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className={contained ? "flex min-h-0 flex-1 flex-col px-5 pb-5 pt-3" : "px-5 pb-5 pt-3"}>{children}</div>
      </div>
    </dialog>
  );
}

/** Consistent right-aligned modal footer: Cancel first, primary action last. */
export function PlacementModalFooter({
  children,
  className,
  sticky = false,
}: {
  children: ReactNode;
  className?: string;
  sticky?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-2 pt-4",
        sticky &&
          "sticky bottom-0 z-10 -mx-5 mt-2 border-t border-[#E5E7EB] bg-white px-5 pb-1 pt-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Destructive submit treatment (shared Button has no destructive variant). */
export const PLACEMENT_MODAL_DESTRUCTIVE_BUTTON =
  "bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90";

/**
 * Focused confirmation/action dialog around one existing server action.
 * Renders hidden fields plus optional extra inputs (e.g. a required reason),
 * closes itself on success (revalidation refreshes the page data), and stays
 * open showing the error when the mutation fails. Cancel performs no mutation.
 */
export function PlacementActionDialog({
  title,
  message,
  fields,
  action,
  submitLabel,
  pendingLabel = "Working…",
  destructive = false,
  size = "sm",
  onClose,
  children,
}: {
  title: string;
  message?: string;
  fields: Record<string, string>;
  action: (formData: FormData) => Promise<PlacementActionResult>;
  submitLabel: string;
  pendingLabel?: string;
  destructive?: boolean;
  size?: PlacementModalSize;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => action(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onClose();
    }
  }, [result, onClose]);

  return (
    <PlacementModal title={title} description={message} size={size} onClose={onClose}>
      <form action={formAction} className="space-y-4">
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {children}
        {result && !result.ok ? (
          <p role="alert" className="whitespace-normal break-words text-sm leading-relaxed text-[var(--issm-danger)]">
            {result.message}
          </p>
        ) : null}
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={pending}
            className={destructive ? PLACEMENT_MODAL_DESTRUCTIVE_BUTTON : undefined}
          >
            {pending ? pendingLabel : submitLabel}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

/**
 * Trigger button + PlacementActionDialog. The dialog mounts only while open,
 * so action state resets between uses.
 */
export function PlacementConfirmActionButton({
  label,
  title,
  message,
  fields,
  action,
  submitLabel,
  pendingLabel,
  destructive = false,
  size = "sm",
  disabled = false,
  triggerVariant = "outline",
  triggerClassName,
  children,
}: {
  label: string;
  title: string;
  message?: string;
  fields: Record<string, string>;
  action: (formData: FormData) => Promise<PlacementActionResult>;
  submitLabel: string;
  pendingLabel?: string;
  destructive?: boolean;
  size?: PlacementModalSize;
  disabled?: boolean;
  triggerVariant?: "default" | "secondary" | "outline" | "ghost";
  triggerClassName?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={triggerVariant}
        className={triggerClassName}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open ? (
        <PlacementActionDialog
          title={title}
          message={message}
          fields={fields}
          action={action}
          submitLabel={submitLabel}
          pendingLabel={pendingLabel}
          destructive={destructive}
          size={size}
          onClose={() => setOpen(false)}
        >
          {children}
        </PlacementActionDialog>
      ) : null}
    </>
  );
}
