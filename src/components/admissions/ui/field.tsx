import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Admissions form field baseline — label, control, help, and error presentation.
 * Does not replace form architecture; wraps existing Input/Select/Textarea.
 */
export function AdmissionsField({
  id,
  label,
  children,
  help,
  error,
  required,
  className,
}: {
  id?: string;
  label: string;
  children: ReactNode;
  help?: string;
  error?: string;
  required?: boolean;
  className?: string;
}) {
  const helpId = id ? `${id}-help` : undefined;
  const errorId = id ? `${id}-error` : undefined;

  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={id}
        className="block text-[length:var(--issm-adm-micro)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]"
      >
        {label}
        {required ? (
          <span className="ml-0.5 font-bold text-[var(--issm-brand,#d91d52)]" aria-hidden>
            *
          </span>
        ) : null}
      </label>
      {children}
      {help && !error ? (
        <p id={helpId} className="m-0 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
          {help}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          className="m-0 text-[length:var(--issm-adm-micro)] font-semibold text-[var(--issm-brand,#d91d52)]"
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Shared control class for native select/textarea inside Admissions forms. */
export const admissionsControlClassName =
  "flex h-[var(--issm-adm-control-h)] w-full cursor-pointer rounded-[var(--issm-radius-control)] border border-[var(--input)] bg-white px-3 text-[length:var(--issm-adm-body)] text-[var(--issm-ink)] shadow-none outline-none transition-colors placeholder:text-[var(--issm-muted)] focus-visible:border-[var(--issm-brand)] focus-visible:ring-2 focus-visible:ring-[var(--issm-focus-ring)] disabled:cursor-not-allowed disabled:bg-[var(--issm-disabled-bg)] disabled:text-[var(--issm-disabled-fg)] disabled:opacity-100";

export const admissionsTextareaClassName =
  "min-h-[96px] w-full cursor-text rounded-[var(--issm-radius-control)] border border-[var(--input)] bg-white px-3 py-2 text-[length:var(--issm-adm-body)] text-[var(--issm-ink)] outline-none transition-colors placeholder:text-[var(--issm-muted)] focus-visible:border-[var(--issm-brand)] focus-visible:ring-2 focus-visible:ring-[var(--issm-focus-ring)] disabled:cursor-not-allowed disabled:bg-[var(--issm-disabled-bg)] disabled:text-[var(--issm-disabled-fg)] disabled:opacity-100";
