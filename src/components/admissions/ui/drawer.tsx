"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Accessible right-side workspace panel for Admissions CRM.
 * Visual foundation for Group C (Lead Workspace) — footer slot for next-action CTAs.
 * Mobile: full-width sheet. Desktop: right drawer.
 */
export function AdmissionsDrawer({
  open,
  onClose,
  onBack,
  title,
  description,
  children,
  footer,
  wide = false,
  closeLabel = "Close",
  backLabel = "Back",
}: {
  open: boolean;
  onClose: () => void;
  /** Optional back control (e.g. Setup Hub → close panel). */
  onBack?: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Sticky footer for primary/secondary actions (Group A foundation). */
  footer?: ReactNode;
  wide?: boolean;
  closeLabel?: string;
  backLabel?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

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
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      previouslyFocused.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="presentation">
      <button
        type="button"
        className="absolute inset-0 cursor-pointer bg-[var(--issm-navy)]/35"
        aria-label="Close panel"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "relative flex h-full w-full flex-col border-l border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-xl",
          "pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]",
          "max-w-full sm:max-w-[min(100%,36rem)]",
          wide && "sm:max-w-[min(100%,48rem)]",
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--issm-line)] px-4 py-3">
          <div className="flex min-w-0 items-start gap-2">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                className="issm-adm-focus-ring inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--issm-line)] text-[var(--issm-navy)] transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)] hover:text-[var(--issm-brand)] active:border-[var(--issm-brand)] active:bg-[var(--issm-brand)] active:text-white"
                aria-label={backLabel}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
            <div className="min-w-0 pt-1.5">
              <h2
                id={titleId}
                className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]"
              >
                {title}
              </h2>
              {description ? (
                <div className="mt-0.5 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
                  {description}
                </div>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="issm-adm-focus-ring inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--issm-line)] text-[var(--issm-navy)] transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)] hover:text-[var(--issm-brand)] active:border-[var(--issm-brand)] active:bg-[var(--issm-brand)] active:text-white"
            aria-label={closeLabel}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">{children}</div>
        {footer ? (
          <footer className="issm-adm-sticky-actions shrink-0 border-t border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-wrap items-center justify-end gap-2">{footer}</div>
          </footer>
        ) : null}
      </div>
    </div>
  );
}
