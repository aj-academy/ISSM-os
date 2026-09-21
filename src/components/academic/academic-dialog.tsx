"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const MODAL_SIZE = {
  sm: "sm:max-w-[440px]",
  md: "sm:max-w-[640px]",
  lg: "sm:max-w-[760px]",
  /** Large Academics forms — ~80–90vw, capped for readability. */
  xl: "w-[min(92vw,1120px)] sm:max-w-[1120px]",
} as const;

export type AcademicDialogSize = keyof typeof MODAL_SIZE;

/**
 * Academics-owned large dialog (native <dialog>).
 * Escape / × / Cancel close; backdrop click does not close form dialogs.
 */
export function AcademicDialog({
  title,
  description,
  size = "xl",
  onClose,
  children,
  footer,
}: {
  title: string;
  description?: string;
  size?: AcademicDialogSize;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      el.showModal();
    }
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      className={cn(
        "academic-dialog m-auto max-h-[90vh] rounded-[12px] border border-[var(--issm-line)] bg-white p-0 text-[var(--issm-ink)] shadow-xl",
        "w-[calc(100vw-1.5rem)] backdrop:bg-[rgba(23,35,58,0.4)]",
        MODAL_SIZE[size],
      )}
    >
      <div className="flex max-h-[90vh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--issm-line)] px-5 py-4">
          <div className="min-w-0 space-y-1">
            <h2 id={titleId} className="text-[18px] font-semibold leading-snug">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="text-[13px] text-[var(--issm-muted)]">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={() => ref.current?.close()}
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-[var(--issm-muted)] transition-colors hover:bg-accent hover:text-[var(--issm-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span aria-hidden className="text-lg leading-none">
              ×
            </span>
          </button>
        </div>
        <div className="academic-dialog-body min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-hidden">
          {children}
        </div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
