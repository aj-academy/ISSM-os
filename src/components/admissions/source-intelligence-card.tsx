"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsModal, AdmissionsSectionCard } from "@/components/admissions/ui";
import type { SourceIntelligenceView } from "@/lib/admissions/source-intelligence";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { setLeadClosingSourceAction } from "@/server/actions/admissions-lead-sources";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";

function formatWhen(value: string | null, timeZone?: string | null) {
  if (!value) return null;
  const formatted = formatAdmissionDateTime(value, timeZone);
  return formatted === "—" ? null : formatted;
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
 * Compact Source Intelligence summary with details in a modal/sheet.
 * Does not change attribution business logic — presentation only.
 */
export function SourceIntelligenceCard({
  intelligence,
  historySources = [],
  canManageClosing = false,
  showLeadLink = false,
  compact: _compact = false,
  timeZone = null,
}: {
  intelligence: SourceIntelligenceView;
  historySources?: AdmissionLeadSourceOption[];
  canManageClosing?: boolean;
  showLeadLink?: boolean;
  compact?: boolean;
  timeZone?: string | null;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const primary =
    intelligence.primarySourceLabel ?? intelligence.latestTouchpointLabel ?? "Not recorded";

  return (
    <>
      <AdmissionsSectionCard title="Source Intelligence">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Primary Source
            </p>
            <p className="m-0 mt-0.5 break-words text-sm font-semibold text-[var(--issm-ink)]">
              {primary}
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setDetailsOpen(true)}>
            View Details
          </Button>
        </div>
        {showLeadLink && intelligence.leadId ? (
          <p className="m-0 mt-2 text-xs">
            <Link
              href={`/admissions/leads/${intelligence.leadId}`}
              className="font-semibold text-[var(--issm-brand)] no-underline hover:underline"
            >
              Open lead{intelligence.leadNumber ? ` ${intelligence.leadNumber}` : ""}
            </Link>
          </p>
        ) : null}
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
          <DetailRow label="First source" value={intelligence.primarySourceLabel} />
          <DetailRow
            label="First received"
            value={formatWhen(intelligence.primaryFirstSeenAt, timeZone)}
          />
          <DetailRow label="Latest source" value={intelligence.latestTouchpointLabel} />
          <DetailRow
            label="Latest detail"
            value={intelligence.latestTouchpointDetail}
          />
          <DetailRow label="Closing / conversion source" value={intelligence.closingSourceLabel} />
          <DetailRow
            label="Closing confirmed"
            value={formatWhen(intelligence.closingSourceSetAt, timeZone)}
          />
          <DetailRow label="Application channel" value={intelligence.applicationChannelLabel} />
          <DetailRow
            label="Touchpoints"
            value={String(intelligence.touchpointCount)}
          />

          <div>
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Source history
            </p>
            {intelligence.subsequentTouchpoints.length === 0 ? (
              <p className="m-0 mt-2 text-sm text-[var(--issm-muted)]">No source touchpoints recorded.</p>
            ) : (
              <ol className="m-0 mt-2 space-y-2 p-0">
                {intelligence.subsequentTouchpoints.map((item, index) => (
                  <li
                    key={`${item.label}-${item.receivedAt ?? index}`}
                    className="list-none border-l-2 border-[var(--issm-navy)]/30 pl-3"
                  >
                    <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                      {formatWhen(item.receivedAt, timeZone) ?? "Date unknown"}
                    </p>
                    <p className="m-0 break-words text-sm font-semibold text-[var(--issm-ink)]">
                      {item.label}
                    </p>
                    {item.detail ? (
                      <p className="m-0 break-words text-[11px] text-[var(--issm-muted)]">{item.detail}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </div>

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
                <form data-issm-confirm="save"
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
                    <Button type="submit" size="sm" disabled={pending || historySources.length === 0} loading={pending} loadingLabel="Saving…">
                      Confirm Closing Source
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setClosingOpen(false)}>
                      Cancel
                    </Button>
                  </div>
                  {message ? <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">{message}</p> : null}
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      </AdmissionsModal>
    </>
  );
}
