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

export function SourceAttributionPanel({
  attribution,
  compact = false,
  showLeadLink = true,
}: {
  attribution: SourceAttributionView;
  /** Tighter spacing for Application Workspace. */
  compact?: boolean;
  showLeadLink?: boolean;
}) {
  const description = attribution.hasLinkedLead
    ? "Primary source remains the original acquisition source. Subsequent provider receipts stay visible where available."
    : "No converted lead is linked to this application yet, so source attribution is not recorded here.";

  return (
    <AdmissionsSectionCard
      title="Source Attribution"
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
            label="Primary Source"
            value={attribution.primarySourceLabel}
            hint={
              attribution.primarySourceLabel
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
            label="Latest Touchpoint"
            value={attribution.latestTouchpointLabel}
            hint={
              attribution.latestTouchpointDetail ??
              (attribution.latestTouchpointLabel
                ? null
                : "No additional touchpoints")
            }
          />
        </div>

        {attribution.subsequentTouchpoints.length > 0 ? (
          <div className="rounded-md border border-dashed border-[var(--issm-line)] px-3 py-2">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Subsequent touchpoints
            </p>
            <ul className="m-0 mt-1.5 space-y-1 p-0 text-xs text-[var(--issm-ink)]">
              {attribution.subsequentTouchpoints.slice(0, compact ? 4 : 8).map((item, index) => (
                <li key={`${item.label}-${item.receivedAt ?? index}`} className="list-none">
                  <span className="font-semibold">{item.label}</span>
                  {item.detail ? (
                    <span className="text-[var(--issm-muted)]"> · {item.detail}</span>
                  ) : null}
                  <span className="text-[var(--issm-muted)]">
                    {" "}
                    · {item.relation === "CREATED" ? "created lead" : "matched duplicate"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="m-0 text-[11px] text-[var(--issm-muted)]">
          Adding source touchpoints is not available in Application Workspace. Provider intake
          continues to record subsequent receipts against the linked lead.
        </p>
      </div>
    </AdmissionsSectionCard>
  );
}
