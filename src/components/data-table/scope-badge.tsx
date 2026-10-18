import { cn } from "@/lib/utils";

export type DataScopeKind = "campus" | "institution";

/**
 * Consistent scope label for campus-owned vs institution-wide datasets.
 * Reusable across Super Admin Data and later module tables.
 */
export function ScopeBadge({
  kind,
  label,
  className,
}: {
  kind: DataScopeKind;
  /** Campus display name, or "Institution-wide" / "All campuses". */
  label: string;
  className?: string;
}) {
  const text = label.trim() || (kind === "institution" ? "Institution-wide" : "Selected campus");
  return (
    <span
      data-testid="data-scope-badge"
      data-scope={kind}
      className={cn(
        "inline-flex max-w-full items-center rounded-md border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide",
        kind === "institution"
          ? "border-[var(--issm-line)] bg-secondary/50 text-[var(--issm-ink)]"
          : "border-[var(--issm-brand)]/30 bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]",
        className,
      )}
      title={
        kind === "institution"
          ? "This dataset is shared across all campuses."
          : "This dataset follows the selected campus."
      }
    >
      <span className="truncate">{text}</span>
    </span>
  );
}
