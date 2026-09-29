import Link from "next/link";
import { AssessmentStatusBadge } from "@/components/academic-assessments/assessment-status-badge";
import { Button } from "@/components/ui/button";
import {
  ASSESSMENT_OPS_VIEW_LABELS,
  FACULTY_ASSESSMENT_OPS_VIEWS,
  assessmentOpsViewHref,
  buildAssessmentMonthGrid,
  groupAssessmentCalendarByDay,
  toAssessmentCalendarEntry,
  type AssessmentCalendarEntry,
  type AssessmentCalendarMode,
  type AssessmentOpsView,
} from "@/lib/academic/assessment-calendar";
import {
  ASSESSMENT_ACTION_LABELS,
  assessmentActionHref,
  assessmentTypeLabel,
  type AssessmentListItem,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";

const MANAGER_OPS: AssessmentOpsView[] = [
  "all",
  "today",
  "week",
  "upcoming",
  "pending",
  "cancelled",
];

function opsForRole(role: AssessmentWorkspaceRole): readonly AssessmentOpsView[] {
  return role === "FACULTY" ? FACULTY_ASSESSMENT_OPS_VIEWS : MANAGER_OPS;
}

export function AssessmentOpsTabs({
  basePath,
  role,
  ops,
  layout,
  counts,
  filtersQuery,
}: {
  basePath: string;
  role: AssessmentWorkspaceRole;
  ops: AssessmentOpsView;
  layout: AssessmentCalendarMode;
  counts: Partial<Record<AssessmentOpsView, number>>;
  /** Current list filter query (without ops/layout) to preserve on tab change. */
  filtersQuery?: Record<string, string>;
}) {
  return (
    <nav aria-label="Assessment operational views" className="space-y-2">
      <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
        {opsForRole(role).map((view) => {
          const current = ops === view;
          const count = counts[view];
          return (
            <li key={view}>
              <Link
                href={assessmentOpsViewHref(basePath, filtersQuery ?? {}, view, layout)}
                aria-current={current ? "page" : undefined}
                data-ops={view}
                className={`inline-flex items-center gap-1 border-b-2 px-3 py-2 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  current
                    ? "border-[var(--issm-ink)] text-[var(--issm-ink)]"
                    : "border-transparent text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
                }`}
              >
                {ASSESSMENT_OPS_VIEW_LABELS[view]}
                {count !== undefined ? <span className="font-normal">({count})</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Assessment layout">
        {(["list", "month"] as const).map((mode) => {
          const current = layout === mode;
          return (
            <Link
              key={mode}
              href={assessmentOpsViewHref(basePath, filtersQuery ?? {}, ops, mode)}
              aria-current={current ? "page" : undefined}
              data-layout={mode}
              className={`rounded-md border px-2.5 py-1 text-[12px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                current
                  ? "border-[var(--issm-ink)] bg-[var(--issm-ink)] text-white"
                  : "border-[var(--issm-line)] text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
              }`}
            >
              {mode === "list" ? "List" : "Month"}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function CompletionPendingBadge() {
  return (
    <span
      data-derived-state="completion-pending"
      className="inline-flex items-center rounded border border-[var(--issm-line)] bg-[#f9fafc] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--issm-ink)]"
    >
      Completion Pending
    </span>
  );
}

function EntryMeta({
  entry,
  timeZone,
}: {
  entry: AssessmentCalendarEntry;
  timeZone: string | null;
}) {
  const start = formatInstantInTimeZone(entry.startsAt, timeZone);
  const end = entry.endsAt ? formatInstantInTimeZone(entry.endsAt, timeZone) : null;
  return (
    <p className="text-[12px] text-[var(--issm-muted)]">
      {entry.subjectLabel} · Section {entry.sectionLabel} · {assessmentTypeLabel(entry.assessmentType)}
      <span className="block">
        {start}
        {end ? ` – ${end}` : ""}
      </span>
    </p>
  );
}

export function AssessmentCalendarList({
  entries,
  basePath,
  timeZone,
}: {
  entries: AssessmentCalendarEntry[];
  basePath: string;
  role: AssessmentWorkspaceRole;
  timeZone: string | null;
}) {
  const days = groupAssessmentCalendarByDay(entries);
  if (days.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8 text-center text-[14px] text-[var(--issm-muted)]">
        No assessments in this view.
      </p>
    );
  }
  return (
    <ul className="space-y-4" aria-label="Assessment calendar list">
      {days.map((day) => (
        <li key={day.date || "unknown"} className="space-y-2">
          <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">
            {day.date || "Date not set"}
          </h3>
          <ul className="space-y-2">
            {day.entries.map((entry) => (
              <li
                key={entry.id}
                data-assessment-status={entry.status}
                data-completion-pending={entry.completionPending ? "true" : "false"}
                className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    {entry.dayLabel ? (
                      <p className="text-[11px] font-semibold text-[var(--issm-muted)]" data-day-label={entry.dayLabel}>
                        {entry.dayLabel}
                      </p>
                    ) : null}
                    <Link
                      href={assessmentActionHref(basePath, entry.id, "VIEW")}
                      className="text-[14px] font-semibold text-[var(--issm-ink)] hover:underline"
                    >
                      {entry.title}
                    </Link>
                    <EntryMeta entry={entry} timeZone={timeZone} />
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <AssessmentStatusBadge status={entry.status} />
                    {entry.completionPending ? <CompletionPendingBadge /> : null}
                  </div>
                </div>
                {entry.completionPending ? (
                  <div className="flex justify-end">
                    <Button asChild size="row" variant="outline">
                      <Link
                        href={assessmentActionHref(basePath, entry.id, "COMPLETE")}
                        aria-label={`${ASSESSMENT_ACTION_LABELS.COMPLETE} ${entry.title}`}
                        data-action="COMPLETE"
                      >
                        Mark Complete
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function AssessmentMonthCalendar({
  entries,
  basePath,
  anchorDate,
  timeZone,
}: {
  entries: AssessmentCalendarEntry[];
  basePath: string;
  anchorDate: string;
  timeZone: string | null;
}) {
  const grid = buildAssessmentMonthGrid(entries, anchorDate);
  if (!grid) {
    return <p className="text-[13px] text-[var(--issm-muted)]">Calendar month is unavailable.</p>;
  }
  return (
    <div className="space-y-2" data-calendar-mode="month" data-year-month={grid.yearMonth}>
      <h3 className="text-[14px] font-semibold text-[var(--issm-ink)]">{grid.yearMonth}</h3>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="Assessment month">
        {grid.days
          .filter((day) => day.entries.length > 0)
          .map((day) => (
            <li key={day.date} className="rounded-md border border-[var(--issm-line)] bg-white p-2">
              <p className="mb-1 text-[12px] font-semibold text-[var(--issm-ink)]">{day.date}</p>
              <ul className="space-y-1">
                {day.entries.map((entry) => (
                  <li key={entry.id} data-assessment-status={entry.status}>
                    <Link
                      href={assessmentActionHref(basePath, entry.id, "VIEW")}
                      className="block text-[12px] font-semibold text-[var(--issm-ink)] hover:underline"
                    >
                      {entry.title}
                    </Link>
                    <p className="text-[11px] text-[var(--issm-muted)]">
                      {entry.subjectLabel} · {formatInstantInTimeZone(entry.startsAt, timeZone)}
                    </p>
                    <AssessmentStatusBadge status={entry.status} />
                    {entry.completionPending ? <CompletionPendingBadge /> : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
      </ul>
      {grid.days.every((d) => d.entries.length === 0) ? (
        <p className="rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8 text-center text-[14px] text-[var(--issm-muted)]">
          No assessments in this month.
        </p>
      ) : null}
    </div>
  );
}

export function AssessmentCalendarPanel({
  items,
  basePath,
  role,
  layout,
  nowIso,
  timeZone,
  monthAnchor,
}: {
  items: AssessmentListItem[];
  basePath: string;
  role: AssessmentWorkspaceRole;
  ops: AssessmentOpsView;
  layout: AssessmentCalendarMode;
  nowIso: string;
  timeZone: string | null;
  monthAnchor: string | null;
}) {
  const entries = items.map((item) => toAssessmentCalendarEntry(item, nowIso, timeZone));
  if (layout === "month" && monthAnchor) {
    return (
      <AssessmentMonthCalendar
        entries={entries}
        basePath={basePath}
        anchorDate={monthAnchor}
        timeZone={timeZone}
      />
    );
  }
  return (
    <AssessmentCalendarList entries={entries} basePath={basePath} role={role} timeZone={timeZone} />
  );
}
