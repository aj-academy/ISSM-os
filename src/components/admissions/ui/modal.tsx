"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Accessible Admissions dialog / mobile sheet.
 * Focus trap + Escape close. Desktop: centered modal. Mobile: full-screen sheet.
 */
export function AdmissionsModal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  elevated = false,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** Stack above another open Admissions modal (e.g. alert over New Lead). */
  elevated?: boolean;
  className?: string;
}) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Prefer the first field control so typing works immediately — never the header Close (X).
    const preferred =
      panel?.querySelector<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])',
      ) ??
      panel?.querySelector<HTMLElement>(
        'button:not([disabled]):not([aria-label="Close"]):not([aria-label="Close dialog"]), [href], [tabindex]:not([tabindex="-1"])',
      );
    preferred?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused.current?.focus?.();
    };
    // Only re-bind when open toggles — unstable onClose identities must not steal focus mid-typing.
  }, [open]);

  if (!open) return null;

  const widthClass =
    size === "sm"
      ? "sm:max-w-md"
      : size === "lg"
        ? "sm:max-w-3xl"
        : size === "xl"
          ? "sm:max-w-4xl"
          : "sm:max-w-xl";
  const tallShell = size === "lg" || size === "xl";

  return (
    <div
      className={cn(
        "fixed inset-0 flex items-stretch justify-center sm:items-center sm:p-4",
        elevated ? "z-[90]" : "z-[80]",
      )}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer bg-[var(--issm-ink)]/40"
        aria-label="Close dialog"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={cn(
          "relative flex h-full w-full flex-col bg-[var(--issm-surface)] shadow-xl",
          elevated ? "z-[91]" : "z-[81]",
          // Sharp desktop chrome; lg/xl use a fixed-height workspace shell.
          "sm:rounded-[2px] sm:border sm:border-[var(--issm-line)]",
          tallShell
            ? "sm:h-[min(92vh,56rem)] sm:max-h-[92vh]"
            : "sm:h-auto sm:max-h-[90vh]",
          widthClass,
          className,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--issm-line)] px-4 py-3 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <h2 id={titleId} className="m-0 text-base font-bold text-[var(--issm-ink)] sm:text-lg">
              {title}
            </h2>
            {description ? (
              <p id={descId} className="m-0 text-xs text-[var(--issm-muted)] sm:text-[13px]">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="issm-adm-focus-ring inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[2px] border border-[var(--issm-line)] text-[var(--issm-navy)] transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)] hover:text-[var(--issm-brand)] active:border-[var(--issm-brand)] active:bg-[var(--issm-brand)] active:text-white"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer ? (
          <div className="issm-adm-sticky-actions flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] px-4 py-3 sm:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
