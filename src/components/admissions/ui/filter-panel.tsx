"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Filter presentation foundation for Prompt 04.
 * Mobile: bottom sheet. Desktop: anchored panel.
 * Does not own query semantics — parents supply Reset / Apply handlers.
 */
export function AdmissionsFilterPanel({
  open,
  onClose,
  title = "Filters",
  description,
  children,
  onReset,
  onApply,
  onCancel,
  resetLabel = "Reset",
  applyLabel = "Apply filters",
  cancelLabel = "Cancel",
  /** Desktop: popover (default) or right-side drawer for complex filter sets. */
  desktopVariant = "popover",
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  onReset?: () => void;
  onApply?: () => void;
  /** Discard draft and close without applying. Defaults to onClose. */
  onCancel?: () => void;
  resetLabel?: string;
  applyLabel?: string;
  cancelLabel?: string;
  desktopVariant?: "popover" | "drawer";
  className?: string;
}) {
  const handleCancel = onCancel ?? onClose;
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const cancelRef = useRef(handleCancel);

  useEffect(() => {
    cancelRef.current = handleCancel;
  }, [handleCancel]);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const panel = panelRef.current;
    const focusable = panel?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    focusable?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelRef.current();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      previouslyFocused.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80]" role="presentation">
      <button
        type="button"
        className="absolute inset-0 bg-[var(--issm-ink)]/25"
        aria-label="Close filters"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={cn(
          "issm-adm-filter-panel absolute inset-x-0 bottom-0 flex max-h-[min(92dvh,40rem)] w-full flex-col rounded-t-[16px] border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow)]",
          desktopVariant === "drawer"
            ? "sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[min(100%,30rem)] lg:w-[32rem] sm:rounded-none sm:border-y-0 sm:border-r-0"
            : "sm:inset-auto sm:right-4 sm:top-20 sm:bottom-auto sm:max-h-[min(80vh,36rem)] sm:w-[min(100%,24rem)] sm:rounded-[var(--issm-radius)]",
          className,
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--issm-line)] px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <h2
              id={titleId}
              className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]"
            >
              {title}
            </h2>
            {description ? (
              <p id={descId} className="m-0 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close"
            className="issm-adm-focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] text-[var(--issm-navy)]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        <footer
          className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3"
          style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
        >
          <Button type="button" variant="ghost" size="sm" onClick={handleCancel}>
            {cancelLabel}
          </Button>
          {onReset ? (
            <Button type="button" variant="outline" size="sm" onClick={onReset}>
              {resetLabel}
            </Button>
          ) : null}
          {onApply ? (
            <Button type="button" size="sm" onClick={onApply}>
              {applyLabel}
            </Button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
