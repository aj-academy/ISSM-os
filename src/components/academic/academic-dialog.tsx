"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

const MODAL_SIZE = {
  sm: "sm:max-w-[440px] max-h-[min(90dvh,640px)]",
  md: "sm:max-w-[640px] max-h-[min(90dvh,720px)]",
  lg: "sm:max-w-[760px] max-h-[min(92dvh,820px)]",
  /** Large Academics forms — ~90–92vw. */
  xl: "w-[min(92vw,1120px)] sm:max-w-[1120px] max-h-[min(92dvh,900px)]",
  /**
   * Maximized workspace for View / Edit / workflow Actions.
   * Desktop: nearly full viewport; mobile: full screen.
   */
  workspace:
    "h-[100dvh] w-[100vw] max-h-[100dvh] max-w-[100vw] rounded-none sm:h-[min(94dvh,960px)] sm:w-[min(96vw,1400px)] sm:max-h-[94dvh] sm:max-w-[1400px] sm:rounded-[2px]",
} as const;

export type AcademicDialogSize = keyof typeof MODAL_SIZE;

/**
 * Academics-owned dialog (native `<dialog>`).
 * Escape / Close / Cancel close; backdrop click does not close.
 * Use `beforeClose` returning false to block close when the form is dirty.
 */
export function AcademicDialog({
  title,
  description,
  subtitle,
  size = "xl",
  onClose,
  beforeClose,
  children,
  footer,
  loading = false,
  error = null,
  onRetry,
}: {
  title: string;
  description?: string;
  subtitle?: string;
  size?: AcademicDialogSize;
  onClose: () => void;
  /** Return false to keep the dialog open (e.g. unsaved changes). */
  beforeClose?: () => boolean;
  children?: ReactNode;
  footer?: ReactNode;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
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
  }, []);

  const isWorkspace = size === "workspace";
  const describedBy = description || subtitle ? descriptionId : undefined;

  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onClose={onClose}
      onCancel={(event) => {
        if (beforeClose && !beforeClose()) event.preventDefault();
      }}
      className={cn(
        "academic-dialog m-auto overflow-hidden border border-[var(--issm-line)] bg-white p-0 text-[var(--issm-ink)] shadow-xl",
        "backdrop:bg-[rgba(23,35,58,0.4)]",
        !isWorkspace && "w-[calc(100vw-1.5rem)] rounded-[2px] sm:rounded-[2px]",
        MODAL_SIZE[size],
      )}
    >
      <div
        className={cn(
          "flex flex-col",
          isWorkspace ? "h-full max-h-[inherit]" : "max-h-[inherit]",
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--issm-line)] px-5 py-3.5">
          <div className="min-w-0 space-y-1">
            <h2
              id={titleId}
              className="text-[length:var(--issm-adm-section,1rem)] font-bold leading-snug text-[var(--issm-ink)] sm:text-lg"
            >
              {title}
            </h2>
            {subtitle || description ? (
              <p
                id={descriptionId}
                className="text-[length:var(--issm-adm-micro,12px)] text-[var(--issm-muted)]"
              >
                {subtitle ?? description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={requestClose}
            className="issm-adm-focus-ring issm-touch flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[2px] text-[var(--issm-muted)] transition-colors hover:bg-[var(--issm-brand-soft)]/40 hover:text-[var(--issm-ink)] focus-visible:outline-none"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>

        <div className="academic-dialog-body min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-hidden">
          {loading ? (
            <IssmLoader variant="section" label="Loading…" className="min-h-[12rem] border-0 bg-transparent" />
          ) : error ? (
            <div className="space-y-4 py-6" role="alert">
              <p className="text-[14px] text-destructive">{error}</p>
              <div className="flex flex-wrap gap-2">
                {onRetry ? (
                  <Button type="button" size="compact" onClick={onRetry}>
                    Retry
                  </Button>
                ) : null}
                <Button type="button" size="compact" variant="outline" onClick={requestClose}>
                  Close
                </Button>
              </div>
            </div>
          ) : (
            children
          )}
        </div>

        {footer && !loading && !error ? (
          <footer className="issm-adm-sticky-actions flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] bg-[var(--issm-surface)] px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}

/** Maximized Academics workspace modal for Actions-column workflows. */
export function AcademicsLargeModal(
  props: Omit<Parameters<typeof AcademicDialog>[0], "size"> & { size?: AcademicDialogSize },
) {
  return <AcademicDialog {...props} size={props.size ?? "workspace"} />;
}
