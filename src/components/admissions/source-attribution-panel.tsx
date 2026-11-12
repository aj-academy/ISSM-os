"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsDrawer, AdmissionsSectionCard } from "@/components/admissions/ui";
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

function SourceDetailsBody({
  attribution,
  showLeadLink,
  canChangePrimary,
  changePrimarySlot,
}: {
  attribution: SourceAttributionView;
  showLeadLink: boolean;
  canChangePrimary: boolean;
  changePrimarySlot: React.ReactNode;
}) {
  const firstReceived = formatWhen(attribution.primaryFirstSeenAt);

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3">
        <AttributionCell
          label="Primary Acquisition"
          value={attribution.primarySourceLabel}
          hint={
            firstReceived
              ? `First received ${firstReceived}`
              : attribution.primarySourceLabel
                ? null
                : "Primary source not recorded"
          }
          locked={Boolean(attribution.primarySourceLabel)}
        />
        <AttributionCell
          label="Enrollment Attribution"
          value={attribution.enrollmentAttributionLabel}
          hint={
            attribution.enrollmentAttributionLabel
              ? null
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
            {attribution.subsequentTouchpoints.slice(0, 12).map((item, index) => (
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
      ) : (
        <p className="m-0 text-xs text-[var(--issm-muted)]">No source history recorded.</p>
      )}

      {showLeadLink && attribution.leadId ? (
        <Button asChild size="sm" variant="outline">
          <Link href={`/admissions/leads/${attribution.leadId}`}>
            Open lead{attribution.leadNumber ? ` ${attribution.leadNumber}` : ""}
          </Link>
        </Button>
      ) : null}

      {canChangePrimary && changePrimarySlot ? <div>{changePrimarySlot}</div> : null}
    </div>
  );
}

export function SourceAttributionPanel({
  attribution,
  compact = false,
  showLeadLink = true,
  canChangePrimary = false,
  changePrimarySlot = null,
  summaryOnly = false,
}: {
  attribution: SourceAttributionView;
  /** Tighter spacing for Application Workspace. */
  compact?: boolean;
  showLeadLink?: boolean;
  canChangePrimary?: boolean;
  changePrimarySlot?: React.ReactNode;
  /** Compact card with details behind a drawer. */
  summaryOnly?: boolean;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const summaryLabel =
    attribution.primarySourceLabel ??
    attribution.enrollmentAttributionLabel ??
    (attribution.hasLinkedLead ? "Linked lead · source pending" : "No linked lead");

  if (summaryOnly) {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 shadow-[var(--issm-shadow-soft)]">
          <div className="min-w-0">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Source
            </p>
            <p className="m-0 mt-0.5 truncate text-sm font-semibold text-[var(--issm-ink)]">
              {summaryLabel}
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setDetailsOpen(true)}>
            View source details
          </Button>
        </div>
        <AdmissionsDrawer
          open={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          title="Source details"
          description={
            attribution.hasLinkedLead
              ? attribution.leadNumber
                ? `Lead ${attribution.leadNumber}`
                : "Linked lead attribution"
              : "No converted lead linked"
          }
        >
          <SourceDetailsBody
            attribution={attribution}
            showLeadLink={showLeadLink}
            canChangePrimary={canChangePrimary}
            changePrimarySlot={changePrimarySlot}
          />
        </AdmissionsDrawer>
      </>
    );
  }

  return (
    <AdmissionsSectionCard
      title="Source"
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
        <SourceDetailsBody
          attribution={attribution}
          showLeadLink={false}
          canChangePrimary={canChangePrimary}
          changePrimarySlot={changePrimarySlot}
        />
      </div>
    </AdmissionsSectionCard>
  );
}
