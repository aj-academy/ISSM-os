import { formatInstitutionDisplayLabel } from "@/lib/admissions/institution-display";
import { cn } from "@/lib/utils";

/**
 * Read-only institution context display.
 * Does not perform switching — Admissions remains institution-scoped via session;
 * campus switching stays with existing CampusSelector / server guards (GSA).
 */
export function AdmissionsInstitutionContext({
  institutionLabel,
  institutionShortName,
  compact = false,
  className,
}: {
  institutionLabel?: string | null;
  institutionShortName?: string | null;
  compact?: boolean;
  className?: string;
}) {
  const full = formatInstitutionDisplayLabel(institutionLabel, institutionShortName);
  if (!full) return null;

  if (compact) {
    const initials =
      institutionShortName?.trim()?.slice(0, 3)?.toUpperCase() ||
      full.slice(0, 1).toUpperCase();
    return (
      <div
        className={cn(
          "flex h-9 w-9 items-center justify-center rounded-[var(--issm-radius-control)] bg-[var(--issm-surface-muted)] text-[10px] font-bold text-[var(--issm-navy)]",
          className,
        )}
        title={full}
        aria-label={`Institution: ${full}`}
      >
        {initials}
      </div>
    );
  }

  return (
    <div className={cn("min-w-0", className)} title={full}>
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        Institution
      </p>
      <p className="issm-adm-truncate-name m-0 text-[12px] font-semibold text-[var(--issm-ink)]">
        {full}
      </p>
    </div>
  );
}
