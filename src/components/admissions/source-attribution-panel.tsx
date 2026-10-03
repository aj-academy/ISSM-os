import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import type { SourceAttributionView } from "@/lib/admissions/source-attribution";

function AttributionCell({
  label,
  value,
  hint,
  locked,
}: {
  label: string;
  value: string | null;
  hint?: string | null;
  locked?: boolean;
}) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2.5">
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
        {locked ? (
          <span className="ml-1 font-medium normal-case text-[var(--issm-muted)]">(locked)</span>
        ) : null}
      </p>
      <p className="m-0 mt-1 text-sm font-semibold text-[var(--issm-ink)]">
        {value ?? "Not recorded"}
      </p>
      {hint ? (
        <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

function formatWhen(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SourceAttributionPanel({
  attribution,
  compact = false,
  showLeadLink = true,
  canChangePrimary = false,
  changePrimarySlot = null,
}: {
  attribution: SourceAttributionView;
  /** Tighter spacing for Application Workspace. */
  compact?: boolean;
  showLeadLink?: boolean;
  canChangePrimary?: boolean;
  changePrimarySlot?: React.ReactNode;
}) {
  const description = attribution.hasLinkedLead
    ? "Primary acquisition source is first-valid. Additional vendors and application channels stay in history."
    : "No converted lead is linked to this application yet, so source attribution is not recorded here.";

  const firstReceived = formatWhen(attribution.primaryFirstSeenAt);

  return (
    <AdmissionsSectionCard
      title="Source"
      description={description}
      actions={
        showLeadLink && attribution.leadId ? (
          <Button asChild size="sm" variant="outline">
            <Link href={`/admissions/leads/${attribution.leadId}`}>
              Open lead{attribution.leadNumber ? ` ${attribution.leadNumber}` : ""}
            </Link>
          </Button>
        ) : null
      }
    >
      <div className={compact ? "space-y-3" : "space-y-4"}>
        <div className="grid gap-2 sm:grid-cols-3">
          <AttributionCell
            label="Primary Acquisition"
            value={attribution.primarySourceLabel}
            hint={
              firstReceived
                ? `First received ${firstReceived}`
                : attribution.primarySourceLabel
                  ? "Primary acquisition source"
                  : "Primary source not recorded"
            }
            locked={Boolean(attribution.primarySourceLabel)}
          />
          <AttributionCell
            label="Enrollment Attribution"
            value={attribution.enrollmentAttributionLabel}
            hint={
              attribution.enrollmentAttributionLabel
                ? "Attributed from the linked lead primary source"
                : "Enrollment attribution not yet available"
            }
          />
          <AttributionCell
            label="Additional sources"
            value={
              attribution.additionalSourceLabels.length > 0
                ? attribution.additionalSourceLabels.join(", ")
                : null
            }
            hint={
              attribution.additionalSourceLabels.length > 0
                ? `${attribution.additionalSourceLabels.length} later encounter(s)`
                : "No additional vendor/source encounters"
            }
          />
        </div>

        {attribution.subsequentTouchpoints.length > 0 ? (
          <div className="rounded-md border border-dashed border-[var(--issm-line)] px-3 py-2">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Source history
            </p>
            <ul className="m-0 mt-1.5 space-y-1 p-0 text-xs text-[var(--issm-ink)]">
              {attribution.subsequentTouchpoints.slice(0, compact ? 4 : 12).map((item, index) => (
                <li key={`${item.label}-${item.receivedAt ?? index}`} className="list-none">
                  <span className="font-semibold">{item.label}</span>
                  {item.detail ? (
                    <span className="text-[var(--issm-muted)]"> · {item.detail}</span>
                  ) : null}
                  <span className="text-[var(--issm-muted)]">
                    {" "}
                    ·{" "}
                    {item.relation === "PRIMARY"
                      ? "first acquisition"
                      : item.relation === "CHANNEL"
                        ? "application / channel"
                        : item.relation === "DUPLICATE"
                          ? "matched existing lead"
                          : item.relation === "CREATED"
                            ? "created lead"
                            : "additional source"}
                  </span>
                  {item.receivedAt ? (
                    <span className="text-[var(--issm-muted)]"> · {formatWhen(item.receivedAt)}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {canChangePrimary && changePrimarySlot ? <div>{changePrimarySlot}</div> : null}
      </div>
    </AdmissionsSectionCard>
  );
}
