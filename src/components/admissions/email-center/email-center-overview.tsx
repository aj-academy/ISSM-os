import {
  AdmissionsEmptyState,
  AdmissionsKpiGrid,
  AdmissionsSectionCard,
  AdmissionsStatCard,
} from "@/components/admissions/ui";
import type { EmailCenterOverview } from "@/server/services/admissions/communications/email-center";

function TrendBars({
  dailyTrend,
}: {
  dailyTrend: EmailCenterOverview["dailyTrend"];
}) {
  const max = Math.max(1, ...dailyTrend.map((d) => d.sent + d.failed + d.pending));
  return (
    <div className="space-y-2">
      {dailyTrend.map((day) => {
        const sentPct = (day.sent / max) * 100;
        const failedPct = (day.failed / max) * 100;
        const pendingPct = (day.pending / max) * 100;
        return (
          <div key={day.date} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-xs">
            <span className="tabular-nums text-[var(--issm-muted)]">{day.date.slice(5)}</span>
            <div className="flex h-2 overflow-hidden rounded bg-[var(--issm-line)]/40">
              <span className="bg-[var(--issm-green)]" style={{ width: `${sentPct}%` }} title={`Sent ${day.sent}`} />
              <span className="bg-[var(--issm-danger)]" style={{ width: `${failedPct}%` }} title={`Failed ${day.failed}`} />
              <span className="bg-[var(--issm-amber)]" style={{ width: `${pendingPct}%` }} title={`Pending ${day.pending}`} />
            </div>
            <span className="tabular-nums text-[var(--issm-muted)]">
              {day.sent}/{day.failed}
            </span>
          </div>
        );
      })}
      <p className="m-0 text-[11px] text-[var(--issm-muted)]">
        Bars: green = SMTP accepted · red = failed · amber = pending/processing. Values show sent/failed.
      </p>
    </div>
  );
}

export function EmailCenterOverviewPanel({ overview }: { overview: EmailCenterOverview }) {
  return (
    <div className="space-y-5">
      <p className="m-0 text-[11px] leading-relaxed text-[var(--issm-muted)]">{overview.deliveryDisclaimer}</p>
      <AdmissionsKpiGrid>
        <AdmissionsStatCard label="Sent today" value={overview.sentToday} tone="success" hint="SMTP accepted" />
        <AdmissionsStatCard label="Sent yesterday" value={overview.sentYesterday} tone="brand" hint="SMTP accepted" />
        <AdmissionsStatCard label="Failed today" value={overview.failedToday} tone="danger" />
        <AdmissionsStatCard label="Pending now" value={overview.pendingNow} tone="warning" />
        <AdmissionsStatCard label="Sent this month" value={overview.sentThisMonth} hint="SMTP accepted" />
        <AdmissionsStatCard
          label="Sent in period"
          value={overview.sentInPeriod}
          hint={overview.dateRangeLabel}
        />
        <AdmissionsStatCard
          label="Failed in period"
          value={overview.failedInPeriod}
          tone="danger"
          hint={overview.dateRangeLabel}
        />
      </AdmissionsKpiGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <AdmissionsSectionCard title="Daily trend" description={`${overview.dailyTrend.length}-day activity (${overview.timeZone})`}>
          {overview.dailyTrend.every((d) => d.sent + d.failed + d.pending === 0) ? (
            <AdmissionsEmptyState title="No email jobs in trend window" description="Activity will appear after emails are queued." />
          ) : (
            <TrendBars dailyTrend={overview.dailyTrend} />
          )}
        </AdmissionsSectionCard>
        <AdmissionsSectionCard title="Breakdown by type" description={overview.dateRangeLabel}>
          <ul className="m-0 list-none space-y-2 p-0">
            {overview.typeBreakdown.map((row) => (
              <li
                key={row.key}
                className="flex items-center justify-between gap-3 border-b border-[var(--issm-line)]/60 py-1.5 text-sm last:border-0"
              >
                <span className="text-[var(--issm-ink)]">{row.label}</span>
                <span className="tabular-nums font-semibold text-[var(--issm-ink)]">{row.count}</span>
              </li>
            ))}
          </ul>
        </AdmissionsSectionCard>
      </div>
    </div>
  );
}
