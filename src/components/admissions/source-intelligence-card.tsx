"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsModal, AdmissionsSectionCard } from "@/components/admissions/ui";
import { ChangePrimarySourceEditor } from "@/components/admissions/change-primary-source-editor";
import type {
  SourceIntelligenceView,
  SourceRankEntry,
} from "@/lib/admissions/source-intelligence";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { setLeadClosingSourceAction } from "@/server/actions/admissions-lead-sources";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import { cn } from "@/lib/utils";

function formatWhen(value: string | null, timeZone?: string | null) {
  if (!value) return null;
  const formatted = formatAdmissionDateTime(value, timeZone);
  return formatted === "—" ? null : formatted;
}

function RankRow({
  entry,
  timeZone,
  action,
  compact = false,
}: {
  entry: SourceRankEntry;
  timeZone?: string | null;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  const added = formatWhen(entry.addedAt, timeZone);
  return (
    <div
      className={cn(
        "flex min-w-0 items-start gap-2 border-b border-[var(--issm-line)] last:border-b-0",
        compact ? "py-1.5" : "gap-3 py-2.5",
        entry.isPrimary && "bg-[var(--issm-brand)]/[0.04]",
      )}
      data-testid={entry.isPrimary ? "source-rank-primary" : `source-rank-${entry.rank}`}
    >
      <div className={cn("shrink-0 pt-0.5", compact ? "w-[4.75rem]" : "w-[5.5rem]")}>
        <span
          className={cn(
            "inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            entry.isPrimary
              ? "bg-[var(--issm-brand)]/15 text-[var(--issm-brand)]"
              : "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
          )}
        >
          {entry.rankLabel}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <p className="m-0 break-words text-sm font-semibold text-[var(--issm-ink)]">
            {entry.label}
          </p>
          {action}
        </div>
        <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
          {added ? `Added ${added}` : "Added date not recorded"}
          {entry.addedBy ? ` · by ${entry.addedBy}` : null}
        </p>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0 border-b border-[var(--issm-line)] py-2 last:border-b-0">
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-0.5 break-words text-sm font-semibold text-[var(--issm-ink)]">
        {value ?? "Not recorded"}
      </p>
    </div>
  );
}

/**
 * Source Intelligence — Primary / Secondary / Tertiary ranks with added-at timestamps.
 */
export function SourceIntelligenceCard({
  intelligence,
  historySources = [],
  canManageClosing = false,
  canChangePrimary = false,
  institutionId = "",
  sourceOptions = [],
  currentPrimarySourceId = "",
  showLeadLink = false,
  compact = false,
  className,
  timeZone = null,
}: {
  intelligence: SourceIntelligenceView;
  historySources?: AdmissionLeadSourceOption[];
  canManageClosing?: boolean;
  canChangePrimary?: boolean;
  institutionId?: string;
  sourceOptions?: AdmissionLeadSourceOption[];
  currentPrimarySourceId?: string;
  showLeadLink?: boolean;
  compact?: boolean;
  className?: string;
  timeZone?: string | null;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const ranked = intelligence.rankedSources;
  const visibleRanks = compact ? ranked.slice(0, 3) : ranked;
  const hiddenRankCount = Math.max(0, ranked.length - visibleRanks.length);
  const primaryLabel =
    ranked[0]?.label ??
    intelligence.primarySourceLabel ??
    intelligence.latestTouchpointLabel ??
    "Not recorded";
  const showPrimaryEditor =
    canChangePrimary && Boolean(intelligence.leadId) && Boolean(institutionId);
  const primaryChanges = intelligence.primaryChanges ?? [];
  const showDetailsButton =
    compact ||
    Boolean(intelligence.closingSourceLabel) ||
    Boolean(intelligence.applicationChannelLabel) ||
    canManageClosing ||
    hiddenRankCount > 0 ||
    ranked.length > 1 ||
    primaryChanges.length > 0;

  return (
    <>
      <AdmissionsSectionCard title="Source Intelligence" className={className}>
        {ranked.length === 0 ? (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Primary
              </p>
              <p className="m-0 mt-0.5 break-words text-sm font-semibold text-[var(--issm-ink)]">
                {primaryLabel}
              </p>
            </div>
            {showPrimaryEditor && intelligence.leadId ? (
              <ChangePrimarySourceEditor
                leadId={intelligence.leadId}
                institutionId={institutionId}
                sources={sourceOptions}
                currentSourceId={currentPrimarySourceId}
                currentLabel={primaryLabel}
                compact
              />
            ) : null}
          </div>
        ) : (
          <div className="min-w-0">
            {visibleRanks.map((entry) => (
              <RankRow
                key={`${entry.rank}-${entry.sourceId ?? entry.label}`}
                entry={entry}
                timeZone={timeZone}
                compact={compact}
                action={
                  entry.isPrimary && showPrimaryEditor && intelligence.leadId ? (
                    <ChangePrimarySourceEditor
                      leadId={intelligence.leadId}
                      institutionId={institutionId}
                      sources={sourceOptions}
                      currentSourceId={currentPrimarySourceId}
                      currentLabel={entry.label}
                      compact
                    />
                  ) : null
                }
              />
            ))}
            {hiddenRankCount > 0 ? (
              <p className="m-0 pt-1 text-[11px] text-[var(--issm-muted)]">
                +{hiddenRankCount} more source{hiddenRankCount === 1 ? "" : "s"}
              </p>
            ) : null}
          </div>
        )}

        {!compact && intelligence.closingSourceLabel ? (
          <p className="m-0 mt-2 text-[11px] text-[var(--issm-muted)]">
            Closing:{" "}
            <span className="font-semibold text-[var(--issm-ink)]">
              {intelligence.closingSourceLabel}
            </span>
            {formatWhen(intelligence.closingSourceSetAt, timeZone)
              ? ` · ${formatWhen(intelligence.closingSourceSetAt, timeZone)}`
              : null}
          </p>
        ) : null}

        {primaryChanges[0] ? (
          <p className="m-0 mt-2 text-[11px] text-[var(--issm-muted)]">
            Last changed by{" "}
            <span className="font-semibold text-[var(--issm-ink)]">
              {primaryChanges[0].changedBy ?? "Unknown"}
            </span>
            {formatWhen(primaryChanges[0].changedAt, timeZone)
              ? ` · ${formatWhen(primaryChanges[0].changedAt, timeZone)}`
              : null}
          </p>
        ) : null}

        <div className="mt-2 flex flex-wrap items-center gap-2">
          {showDetailsButton ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDetailsOpen(true)}>
              View details
            </Button>
          ) : null}
          {showLeadLink && intelligence.leadId ? (
            <Link
              href={`/admissions/leads/${intelligence.leadId}`}
              className="text-xs font-semibold text-[var(--issm-brand)] no-underline hover:underline"
            >
              Open lead{intelligence.leadNumber ? ` ${intelligence.leadNumber}` : ""}
            </Link>
          ) : null}
        </div>
      </AdmissionsSectionCard>

      <AdmissionsModal
        open={detailsOpen}
        onClose={() => {
          setDetailsOpen(false);
          setClosingOpen(false);
          setMessage(null);
        }}
        title="Source Intelligence"
        size="lg"
        footer={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDetailsOpen(false);
              setClosingOpen(false);
            }}
          >
            Close
          </Button>
        }
      >
        <div className="min-w-0 space-y-3">
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Source ranks
            </p>
            <div className="mt-1 rounded-md border border-[var(--issm-line)] px-3">
              {ranked.length === 0 ? (
                <p className="m-0 py-2 text-sm text-[var(--issm-muted)]">No sources recorded.</p>
              ) : (
                ranked.map((entry) => (
                  <RankRow
                    key={`modal-${entry.rank}-${entry.sourceId ?? entry.label}`}
                    entry={entry}
                    timeZone={timeZone}
                  />
                ))
              )}
            </div>
          </div>

          {primaryChanges.length > 0 ? (
            <div>
              <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Primary source changes
              </p>
              <ol className="m-0 mt-2 space-y-2 p-0">
                {primaryChanges.map((change) => (
                  <li
                    key={change.id}
                    className="list-none rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-3 py-2"
                  >
                    <p className="m-0 break-words text-sm font-semibold text-[var(--issm-ink)]">
                      {change.fromLabel ?? "—"} → {change.toLabel ?? "—"}
                    </p>
                    <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
                      {change.changedBy ?? "Unknown"}
                      {formatWhen(change.changedAt, timeZone)
                        ? ` · ${formatWhen(change.changedAt, timeZone)}`
                        : null}
                    </p>
                    {change.reason ? (
                      <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
                        Reason: {change.reason}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          <DetailRow label="Latest source" value={intelligence.latestTouchpointLabel} />
          <DetailRow label="Latest detail" value={intelligence.latestTouchpointDetail} />
          <DetailRow label="Closing / conversion source" value={intelligence.closingSourceLabel} />
          <DetailRow
            label="Closing confirmed"
            value={formatWhen(intelligence.closingSourceSetAt, timeZone)}
          />
          <DetailRow label="Application channel" value={intelligence.applicationChannelLabel} />
          <DetailRow label="Touchpoints" value={String(intelligence.touchpointCount)} />

          {canManageClosing && intelligence.leadId ? (
            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setClosingOpen((value) => !value)}
              >
                {closingOpen ? "Hide closing source" : "Manage Closing Source"}
              </Button>
              {closingOpen ? (
                <form
                  data-issm-confirm="save"
                  className="mt-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const formData = new FormData(event.currentTarget);
                    setPending(true);
                    setMessage(null);
                    void setLeadClosingSourceAction(formData).then((result) => {
                      setPending(false);
                      setMessage(result.message);
                      if (result.ok) setClosingOpen(false);
                    });
                  }}
                >
                  <input type="hidden" name="leadId" value={intelligence.leadId} />
                  <label className="block text-sm font-semibold text-[var(--issm-ink)]">
                    Closing / Conversion Source
                    <select
                      name="sourceId"
                      required
                      className="mt-1 w-full min-w-0 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm"
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Select from known history…
                      </option>
                      {historySources.map((source) => (
                        <option key={source.id} value={source.id}>
                          {source.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mt-2 block text-sm font-semibold text-[var(--issm-ink)]">
                    Note (optional)
                    <input
                      name="note"
                      className="mt-1 w-full min-w-0 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm"
                      placeholder="Optional note"
                    />
                  </label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={pending || historySources.length === 0}
                      loading={pending}
                      loadingLabel="Saving…"
                    >
                      Confirm Closing Source
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setClosingOpen(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                  {message ? (
                    <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">{message}</p>
                  ) : null}
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      </AdmissionsModal>
    </>
  );
}
