import { cn } from "@/lib/utils";

const IMPORT_STEPS = ["Upload", "Map columns", "Settings", "Review", "Import results"] as const;

export function LeadImportStepper({ current }: { current: 1 | 2 | 3 | 4 | 5 }) {
  return (
    <nav aria-label="Import steps" className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3">
      <ol className="m-0 grid list-none grid-cols-5 gap-1 p-0 sm:gap-3">
        {IMPORT_STEPS.map((label, index) => {
          const step = index + 1;
          const active = step === current;
          const complete = step < current;
          return (
            <li key={label} aria-current={active ? "step" : undefined} className="min-w-0">
              <div className={cn("flex flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-center sm:flex-row sm:text-left", active && "bg-[var(--issm-brand-soft)]")}>
                <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold", active ? "bg-[var(--issm-navy)] text-white" : complete ? "bg-[var(--issm-success-soft)] text-[var(--issm-green)]" : "bg-[var(--issm-bg)] text-[var(--issm-muted)]")} aria-hidden="true">{complete ? "✓" : step}</span>
                <span className={cn("text-[10px] font-medium leading-4 sm:text-xs", active ? "text-[var(--issm-ink)]" : "text-[var(--issm-muted)]")}>{label}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
