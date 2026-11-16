"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { automationControlClassName } from "@/components/admissions/automation/automation-shell";
import {
  EMAIL_CENTER_DATE_PRESETS,
  EMAIL_CENTER_ORIGIN_FILTERS,
  EMAIL_CENTER_STATUS_FILTERS,
  emailCenterFiltersToParams,
  type EmailCenterFilters,
} from "@/lib/admissions/email-center/filters";
import { EMAIL_CENTER_TYPE_KEYS, EMAIL_CENTER_TYPE_LABELS } from "@/lib/admissions/email-center/classify";

const DATE_LABELS: Record<(typeof EMAIL_CENTER_DATE_PRESETS)[number], string> = {
  TODAY: "Today",
  YESTERDAY: "Yesterday",
  LAST_7_DAYS: "Last 7 Days",
  LAST_30_DAYS: "Last 30 Days",
  THIS_MONTH: "This Month",
  PREVIOUS_MONTH: "Previous Month",
  CUSTOM: "Custom Date Range",
};

export function EmailCenterFiltersForm({
  filters,
  showSearch = false,
  showReport = false,
  showTrend = false,
}: {
  filters: EmailCenterFilters;
  showSearch?: boolean;
  showReport?: boolean;
  showTrend?: boolean;
}) {
  const router = useRouter();

  return (
    <AdmissionsSectionCard title="Filters" description="Institution-scoped email jobs. Dates use Asia/Kolkata (or institution timezone).">
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next: EmailCenterFilters = {
            ...filters,
            datePreset: String(data.get("datePreset") ?? filters.datePreset) as EmailCenterFilters["datePreset"],
            customFrom: String(data.get("from") ?? "").trim() || null,
            customTo: String(data.get("to") ?? "").trim() || null,
            status: String(data.get("status") ?? "ALL") as EmailCenterFilters["status"],
            emailType: String(data.get("emailType") ?? "ALL") as EmailCenterFilters["emailType"],
            origin: String(data.get("origin") ?? "ALL") as EmailCenterFilters["origin"],
            recipientQuery: String(data.get("recipient") ?? "").trim(),
            subjectQuery: String(data.get("subject") ?? "").trim(),
            report: String(data.get("report") ?? filters.report) as EmailCenterFilters["report"],
            trendDays: String(data.get("trendDays") ?? filters.trendDays) === "30" ? 30 : 7,
            page: 1,
            jobId: null,
          };
          const params = emailCenterFiltersToParams(next);
          const qs = params.toString();
          router.push(qs ? `/admissions/email-center?${qs}` : "/admissions/email-center");
        }}
      >
        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          Date range
          <select name="datePreset" defaultValue={filters.datePreset} className={automationControlClassName}>
            {EMAIL_CENTER_DATE_PRESETS.map((p) => (
              <option key={p} value={p}>
                {DATE_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          From (custom)
          <input
            type="date"
            name="from"
            defaultValue={filters.customFrom ?? ""}
            className={automationControlClassName}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          To (custom)
          <input
            type="date"
            name="to"
            defaultValue={filters.customTo ?? ""}
            className={automationControlClassName}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          Status
          <select name="status" defaultValue={filters.status} className={automationControlClassName}>
            {EMAIL_CENTER_STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {s === "ALL" ? "All statuses" : s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          Email type
          <select name="emailType" defaultValue={filters.emailType} className={automationControlClassName}>
            <option value="ALL">All types</option>
            {EMAIL_CENTER_TYPE_KEYS.map((key) => (
              <option key={key} value={key}>
                {EMAIL_CENTER_TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          Origin
          <select name="origin" defaultValue={filters.origin} className={automationControlClassName}>
            {EMAIL_CENTER_ORIGIN_FILTERS.map((o) => (
              <option key={o} value={o}>
                {o === "ALL" ? "All origins" : o === "AUTOMATIC" ? "Automatic" : o === "MANUAL" ? "Manual" : "Diagnostic"}
              </option>
            ))}
          </select>
        </label>
        {showTrend ? (
          <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
            Trend window
            <select name="trendDays" defaultValue={String(filters.trendDays)} className={automationControlClassName}>
              <option value="7">7-day trend</option>
              <option value="30">30-day trend</option>
            </select>
          </label>
        ) : null}
        {showReport ? (
          <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
            Report
            <select name="report" defaultValue={filters.report} className={automationControlClassName}>
              <option value="daily">Daily Email Activity</option>
              <option value="type">Email Type Breakdown</option>
              <option value="status">Successful vs Failed</option>
              <option value="origin">Manual vs Automatic</option>
              <option value="history">Date-Range Email History</option>
            </select>
          </label>
        ) : null}
        {showSearch ? (
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Recipient search
              <input
                name="recipient"
                defaultValue={filters.recipientQuery}
                placeholder="email fragment"
                className={automationControlClassName}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Subject search
              <input
                name="subject"
                defaultValue={filters.subjectQuery}
                placeholder="subject fragment"
                className={automationControlClassName}
              />
            </label>
          </>
        ) : null}
        <div className="flex items-end">
          <Button type="submit" size="sm">
            Apply filters
          </Button>
        </div>
      </form>
    </AdmissionsSectionCard>
  );
}
