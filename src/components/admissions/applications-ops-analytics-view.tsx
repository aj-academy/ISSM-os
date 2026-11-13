import Link from "next/link";
import {
  AdmissionsSectionCard,
  AdmissionsStatCard,
} from "@/components/admissions/ui";
import type {
  AdmissionsPopulationScope,
  BusinessFunnelStage,
  BusinessQueueStageKey,
  SeatCapacityHealth,
} from "@/lib/admissions/business-journey";

export type ApplicationsOperationsAnalyticsViewModel = {
  overview: {
    totalLeads: number;
    applications: number;
    inAdmissionRounds: number;
    activeInJourney: number;
    readyToConfirm: number;
    confirmed: number;
    conversionPercent: number | null;
  };
  seatHealth: SeatCapacityHealth;
  scope: AdmissionsPopulationScope;
  funnel: BusinessFunnelStage[];
  processQueue: Array<{
    key: BusinessQueueStageKey;
    label: string;
    value: number;
    href: string;
  }>;
};

function formatPct(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return "—";
  return `${value}%`;
}

/**
 * Presentational operations analytics for Applications.
 * Kept free of client hooks so the page can stream it behind Suspense.
 */
export function ApplicationsOpsAnalyticsView({
  analytics,
  awardingUniversityId = "",
}: {
  analytics: ApplicationsOperationsAnalyticsViewModel;
  awardingUniversityId?: string;
}) {
  const overview = analytics.overview;
  const seatHealth = analytics.seatHealth;
  const funnel = analytics.funnel ?? [];
  const processQueue = analytics.processQueue ?? [];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <AdmissionsStatCard
          label="Applications"
          value={overview?.applications ?? 0}
          tone="brand"
          className="!py-2.5"
        />
        <AdmissionsStatCard
          label="Active in journey"
          value={overview?.activeInJourney ?? 0}
          className="!py-2.5"
        />
        <AdmissionsStatCard
          label="Confirmed"
          value={overview?.confirmed ?? 0}
          tone="success"
          className="!py-2.5"
        />
        <AdmissionsStatCard
          label="Capacity"
          value={seatHealth?.seatCapacity ?? "—"}
          hint={
            awardingUniversityId
              ? `${seatHealth?.label ?? "Seat capacity"} · Offering-wide`
              : seatHealth?.label
          }
          className="!py-2.5"
        />
        <AdmissionsStatCard
          label="Remaining"
          value={
            seatHealth == null || seatHealth.seatCapacity == null
              ? "—"
              : seatHealth.overCapacity
                ? `Over by ${Math.max(0, seatHealth.confirmed - seatHealth.seatCapacity)}`
                : (seatHealth.remaining ?? 0)
          }
          hint={awardingUniversityId ? "Offering-wide" : undefined}
          tone={seatHealth?.overCapacity ? "danger" : "default"}
          className="!py-2.5"
        />
        <AdmissionsStatCard
          label="App → Confirmed %"
          value={formatPct(overview?.conversionPercent)}
          tone="brand"
          className="!py-2.5"
        />
      </div>

      {funnel.length > 0 ? (
        <AdmissionsSectionCard
          title="Reached funnel"
          description="Applicants who reached each round — click to filter by reached stage."
        >
          <ol className="m-0 flex w-full min-w-0 max-w-full gap-2 overflow-x-auto p-0 pb-1 max-[1024px]:[contain:inline-size]">
            {funnel.map((stage, index) => (
              <li key={stage.key} className="list-none min-w-[8.5rem] shrink-0 flex-1">
                <Link
                  href={stage.href}
                  className="block h-full rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-2.5 py-2 no-underline transition hover:border-[var(--issm-brand)]/40"
                >
                  <p className="m-0 truncate text-[11px] font-semibold text-[var(--issm-ink)]">
                    {stage.label}
                  </p>
                  <p className="m-0 mt-0.5 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
                    {stage.count}
                  </p>
                  {index > 0 ? (
                    <p className="m-0 mt-0.5 text-[10px] text-[var(--issm-muted)]">
                      {formatPct(stage.conversionFromPrevious)} from prior
                      {stage.dropOffFromPrevious != null
                        ? ` · −${stage.dropOffFromPrevious} drop-off`
                        : ""}
                    </p>
                  ) : (
                    <p className="m-0 mt-0.5 text-[10px] text-[var(--issm-muted)]">
                      Submitted applications
                    </p>
                  )}
                </Link>
              </li>
            ))}
          </ol>
        </AdmissionsSectionCard>
      ) : null}

      {processQueue.length > 0 ? (
        <AdmissionsSectionCard
          title="Current workload"
          description="Applications currently waiting in each business round."
        >
          <ul className="m-0 grid gap-1.5 p-0 sm:grid-cols-2 xl:grid-cols-4">
            {processQueue.map((item) => (
              <li key={item.key} className="list-none">
                <Link
                  href={item.href}
                  className="flex items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] px-2.5 py-2 no-underline transition hover:border-[var(--issm-brand)]/40"
                >
                  <span className="truncate text-[12px] font-semibold text-[var(--issm-ink)]">
                    {item.label}
                  </span>
                  <span className="tabular-nums text-[13px] font-bold text-[var(--issm-ink)]">
                    {item.value}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}

export function ApplicationsOpsAnalyticsFallback() {
  return (
    <div
      className="rounded-[10px] border border-dashed border-[var(--issm-line)] px-4 py-6"
      aria-busy="true"
      aria-label="Loading applications analytics"
    >
      <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">
        Loading funnel and workload metrics…
      </p>
      <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
        The applications list is available now. Journey analytics continue loading in the background.
      </p>
    </div>
  );
}
