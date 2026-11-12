"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import type { SourceIntelligenceView } from "@/lib/admissions/source-intelligence";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { LeadSourceJourney } from "@/components/admissions/lead-source-journey";
import { setLeadClosingSourceAction } from "@/server/actions/admissions-lead-sources";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";

function formatWhen(value: string | null, timeZone?: string | null) {
  if (!value) return null;
  const formatted = formatAdmissionDateTime(value, timeZone);
  return formatted === "—" ? null : formatted;
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | null;
  hint?: string | null;
}) {
  return (
    <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5">
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-sm font-semibold text-[var(--issm-ink)]">
        {value ?? "Not recorded"}
      </p>
      {hint ? <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">{hint}</p> : null}
    </div>
  );
}

export function SourceIntelligenceCard({
  intelligence,
  historySources = [],
  canManageClosing = false,
  showLeadLink = false,
  compact = false,
  timeZone = null,
}: {
  intelligence: SourceIntelligenceView;
  historySources?: AdmissionLeadSourceOption[];
  canManageClosing?: boolean;
  showLeadLink?: boolean;
  compact?: boolean;
  timeZone?: string | null;
}) {
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const description = intelligence.hasLinkedLead
    ? "First acquisition, latest touch, closing source and application channel stay independent."
    : "No converted lead is linked yet, so source intelligence is not recorded here.";

  return (
    <AdmissionsSectionCard
      title="Source Intelligence"
      description={description}
      actions={
        showLeadLink && intelligence.leadId ? (
          <Button asChild size="sm" variant="outline">
            <Link href={`/admissions/leads/${intelligence.leadId}`}>
              Open lead{intelligence.leadNumber ? ` ${intelligence.leadNumber}` : ""}
            </Link>
          </Button>
        ) : null
      }
    >
      <div className={compact ? "space-y-3" : "space-y-4"}>
        <LeadSourceJourney
          steps={[
            {
              key: "first",
              label: "First Source",
              value: intelligence.primarySourceLabel,
              hint: formatWhen(intelligence.primaryFirstSeenAt, timeZone)
                ? `First received ${formatWhen(intelligence.primaryFirstSeenAt, timeZone)}`
                : "Original acquisition (first-valid)",
            },
            {
              key: "latest",
              label: "Latest Source",
              value: intelligence.latestTouchpointLabel,
              hint: intelligence.latestTouchpointDetail ?? "Most recent acquisition touchpoint",
            },
            {
              key: "closing",
              label: "Closing Source",
              value: intelligence.closingSourceLabel,
              hint: intelligence.closingSourceSetAt
                ? `Confirmed ${formatWhen(intelligence.closingSourceSetAt, timeZone)}`
                : "Authorised conversion attribution",
            },
          ]}
        />

        <div className="grid gap-2 sm:grid-cols-2">
          <Metric
            label="Application Channel"
            value={intelligence.applicationChannelLabel}
            hint="Where the application was submitted — not acquisition"
          />
          <Metric
            label="Touchpoints"
            value={String(intelligence.touchpointCount)}
            hint="Recorded source events for this lead"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-[var(--issm-ink)]">
            {intelligence.touchpointCount} source touchpoint
            {intelligence.touchpointCount === 1 ? "" : "s"}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => setJourneyOpen((v) => !v)}>
            {journeyOpen ? "Hide Source Journey" : "View Source Journey"}
          </Button>
          {canManageClosing && intelligence.leadId ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setClosingOpen((v) => !v)}>
              Manage Closing Source
            </Button>
          ) : null}
        </div>

        {journeyOpen ? (
          <div className="rounded-lg border border-dashed border-[var(--issm-line)] px-3 py-3">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Source Journey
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
                    <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{item.label}</p>
                    <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                      {item.relation === "PRIMARY"
                        ? "First acquisition"
                        : item.relation === "DUPLICATE"
                          ? "Duplicate intake"
                          : item.relation === "CHANNEL"
                            ? "Application / channel"
                            : item.relation === "CREATED"
                              ? "Created lead"
                              : "Additional source"}
                      {item.detail ? ` · ${item.detail}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : null}

        {closingOpen && intelligence.leadId ? (
          <form
            className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3"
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
                className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm"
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
                className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm"
                placeholder="Why this source closed the lead"
              />
            </label>
            <div className="mt-3 flex gap-2">
              <Button type="submit" size="sm" disabled={pending || historySources.length === 0}>
                {pending ? "Saving…" : "Confirm Closing Source"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setClosingOpen(false)}>
                Cancel
              </Button>
            </div>
            {historySources.length === 0 ? (
              <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">
                Closing source must come from this lead&apos;s known source history.
              </p>
            ) : null}
            {message ? <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">{message}</p> : null}
          </form>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
