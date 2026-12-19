import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Canonical Admissions section surface.
 * Prefer this over raw shadcn Card for page chrome (Group A / dual-chrome reduction).
 */
export function AdmissionsSectionCard({
  id,
  title,
  description,
  actions,
  count,
  children,
  className,
  inset = false,
}: {
  id?: string;
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Optional count / status chip beside the title. */
  count?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Quieter inset surface for nested groupings (not a floating card). */
  inset?: boolean;
}) {
  return (
    <section
      id={id}
      className={cn(
        inset
          ? "rounded-[12px] border border-[var(--issm-line)] bg-[var(--issm-surface-muted)]/60"
          : "rounded-[12px] border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow-soft)]",
        className,
      )}
    >
      {title || description || actions || count ? (
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--issm-line)] px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {title ? (
                <h2 className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]">
                  {title}
                </h2>
              ) : null}
              {count ? <div className="shrink-0">{count}</div> : null}
            </div>
            {description ? (
              <div className="mt-0.5 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
                {description}
              </div>
            ) : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export function AdmissionsFilterBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid w-full min-w-0 max-w-full grid-cols-1 items-end gap-2 overflow-x-auto rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface-muted)]/70 p-2.5 max-[1024px]:[contain:inline-size] sm:flex sm:flex-wrap",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Dense operational table baseline.
 * Set `stickyHeader` when the wrapping scroll region is tall enough to benefit.
 */
export function AdmissionsDataTable({
  children,
  className,
  stickyHeader = true,
  cards,
}: {
  children: ReactNode;
  className?: string;
  stickyHeader?: boolean;
  /**
   * Record list shown below 1025px. The desktop table is unchanged at that width and above.
   * Pass `<li>` elements; this component supplies the list.
   */
  cards?: ReactNode;
}) {
  return (
    <>
      {cards ? (
        <ul className="m-0 min-w-0 list-none space-y-2 p-0 min-[1025px]:hidden">{cards}</ul>
      ) : null}
      <div
        className={cn(
          "issm-table-wrap min-w-0 max-w-full overflow-x-auto rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow-soft)] [contain:inline-size]",
          cards && "hidden min-[1025px]:block",
          stickyHeader && "issm-adm-table-sticky max-h-[min(70vh,40rem)] overflow-y-auto",
          className,
        )}
      >
      <table
        className={cn(
          "w-full min-w-[640px] max-w-none border-collapse text-left text-[12px] leading-snug",
          "[&_th]:whitespace-nowrap [&_th]:px-2.5 [&_th]:py-2 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-[var(--issm-muted)]",
          "[&_td]:px-2.5 [&_td]:py-2 [&_td]:align-middle [&_td]:text-[var(--issm-ink)]",
          "[&_tbody_tr]:border-t [&_tbody_tr]:border-[var(--issm-line)]",
          "[&_tbody_tr:nth-child(even)]:bg-[var(--issm-bg)]/40",
          "[&_tbody_tr:hover]:bg-[var(--issm-brand-soft)]/40",
          "[&_tbody_tr[aria-selected='true']]:bg-[var(--issm-brand-soft)]",
          "[&_tbody_tr[data-selected='true']]:bg-[var(--issm-brand-soft)]",
        )}
      >
        {children}
      </table>
    </div>
    </>
  );
}
