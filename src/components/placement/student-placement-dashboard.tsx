"use client";

import Link from "next/link";
import {
  StudentChip,
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentPageIntro,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
  studentAssessmentOutcomeLabel,
} from "@/components/placement/student-journey";
import {
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";
import type { PlacementStudentSummary } from "@/server/services/placement/dashboard-summary";
import {
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  selectionDecisionLabelForStage,
} from "@/types/placement";

function ratio(part: number, total: number) {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export function StudentPlacementDashboard({ summary }: { summary: PlacementStudentSummary }) {
  const awaiting = summary.opportunities.filter((row) => !row.existing_response);
  const registered = summary.opportunities.filter((row) => row.existing_response === "REGISTERED");
  const pendingAssessments = summary.assessments.filter((row) => row.status !== "RESULTS_PUBLISHED");
  const publishedAssessments = summary.assessments.filter(
    (row) => row.status === "RESULTS_PUBLISHED",
  );
  const publishedSelection = summary.selection.filter((row) => Boolean(row.decision));
  const latestSelection = [...summary.selection].reverse()[0] ?? null;
  const needsAttention = awaiting.length > 0 || pendingAssessments.length > 0;

  const progress = [
    {
      label: "Drive responses",
      value: ratio(
        summary.registered + summary.notInterested,
        summary.openEligible,
      ),
      detail:
        summary.openEligible > 0
          ? `${summary.registered + summary.notInterested} of ${summary.openEligible}`
          : "None open",
    },
    {
      label: "Assessments published",
      value: ratio(publishedAssessments.length, summary.assessments.length),
      detail:
        summary.assessments.length > 0
          ? `${publishedAssessments.length} of ${summary.assessments.length}`
          : "None yet",
    },
    {
      label: "Selection updates",
      value: ratio(publishedSelection.length, summary.selection.length),
      detail:
        summary.selection.length > 0
          ? `${publishedSelection.length} of ${summary.selection.length}`
          : "None yet",
    },
  ];

  const comparison = [
    { label: "Awaiting", value: summary.awaitingResponse },
    { label: "Registered", value: summary.registered },
    { label: "Assessments", value: summary.assessments.length },
  ];
  const comparisonMax = Math.max(1, ...comparison.map((item) => item.value));

  return (
    <StudentPaletteScope className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StudentPageIntro>
          Review open opportunities, respond to drives, and follow your assessments and selection
          progress in one place.
        </StudentPageIntro>
        <StudentJourneyNav />
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--student-red)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
        <section className="relative overflow-hidden rounded-[20px] bg-[var(--student-navy)] px-5 py-6 text-[var(--student-white)] sm:px-7 sm:py-7">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-2/5 bg-[radial-gradient(circle_at_70%_40%,rgba(234,242,248,0.18),transparent_62%)]"
          />
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--student-blue-soft)]">
            Your placement
          </p>
          <h2 className="relative mt-2 max-w-xl text-2xl font-semibold tracking-tight sm:text-[28px]">
            {awaiting.length > 0
              ? `${awaiting.length} drive${awaiting.length === 1 ? "" : "s"} need your response`
              : pendingAssessments.length > 0
                ? `${pendingAssessments.length} assessment${pendingAssessments.length === 1 ? "" : "s"} are in progress`
                : "Nothing needs your attention right now"}
          </h2>
          <p className="relative mt-2 max-w-lg text-sm text-[var(--student-blue-soft)]">
            {needsAttention
              ? "Complete the next step to keep your placement journey moving."
              : "Your registrations, assessments, and selection updates will appear here as they are released."}
          </p>
          <div className="relative mt-5">
            <Link
              href={
                awaiting.length > 0
                  ? PLACEMENTS_MY_DRIVES
                  : pendingAssessments.length > 0
                    ? PLACEMENTS_MY_ASSESSMENTS
                    : PLACEMENTS_MY_DRIVES
              }
              className="inline-flex h-10 items-center rounded-full bg-[var(--student-red)] px-5 text-sm font-semibold text-[var(--student-white)] hover:opacity-90"
            >
              {awaiting.length > 0
                ? "Respond to drives"
                : pendingAssessments.length > 0
                  ? "View assessments"
                  : "View my drives"}
            </Link>
          </div>
        </section>

        <div className="grid grid-cols-3 gap-3 xl:grid-cols-1">
          <RailStat
            label="Awaiting response"
            value={summary.awaitingResponse}
            emphasize={summary.awaitingResponse > 0}
          />
          <RailStat label="Registered" value={summary.registered} />
          <RailStat label="Assessments" value={summary.assessments.length} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <StudentSurface>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--student-blue)]">Your progress</h2>
          </div>
          <ul className="mt-5 space-y-4">
            {progress.map((item) => (
              <li key={item.label}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-[var(--student-navy)]">{item.label}</span>
                  <span className="text-[var(--student-muted)]">{item.detail}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--student-blue-soft)]">
                  <div
                    className="h-full rounded-full bg-[var(--student-blue)]"
                    style={{ width: `${item.value}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </StudentSurface>

        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--student-blue)]">Current activity</h2>
          <div className="mt-5 flex items-end gap-3">
            {comparison.map((item) => (
              <div key={item.label} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                <div className="flex h-28 w-full items-end justify-center rounded-[14px] bg-[var(--student-page)] px-2 pb-2">
                  <div
                    className="w-7 rounded-t-md bg-[var(--student-blue)]"
                    style={{ height: `${Math.max(8, (item.value / comparisonMax) * 88)}px` }}
                  />
                </div>
                <p className="text-lg font-semibold text-[var(--student-navy)]">{item.value}</p>
                <p className="text-center text-[11px] font-medium text-[var(--student-muted)]">
                  {item.label}
                </p>
              </div>
            ))}
          </div>
        </StudentSurface>
      </div>

      <StudentSurface>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--student-blue)]">Opportunities</h2>
            <p className="mt-1 text-sm text-[var(--student-muted)]">
              Open eligible drives waiting for a response.
            </p>
          </div>
          <Link
            href={PLACEMENTS_MY_DRIVES}
            className="inline-flex h-8 items-center rounded-full border border-[var(--student-border)] px-3 text-xs font-semibold text-[var(--student-blue)] hover:bg-[var(--student-blue-soft)]"
          >
            View all drives
          </Link>
        </div>
        {awaiting.length === 0 ? (
          <div className="mt-4">
            <StudentEmptyCopy
              title="No placement opportunities are available for you right now."
              description="Eligible open drives will appear here when registration is open."
            />
          </div>
        ) : (
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {awaiting.slice(0, 3).map((row) => (
              <li
                key={row.drive_id}
                className="rounded-[16px] border border-[var(--student-border)] bg-[var(--student-page)] px-4 py-4"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--student-blue-soft)] text-sm font-semibold text-[var(--student-blue)]">
                  {(row.company_name || row.title).slice(0, 1).toUpperCase()}
                </span>
                <p className="mt-3 text-sm font-semibold text-[var(--student-navy)]">{row.title}</p>
                <p className="mt-1 text-xs text-[var(--student-muted)]">
                  {[row.company_name, row.drive_code].filter(Boolean).join(" · ")}
                </p>
                <p className="mt-1 text-xs text-[var(--student-muted)]">
                  Deadline {formatStudentDateTime(row.registration_deadline)}
                </p>
                <div className="mt-3">
                  <StudentChip label="Eligible" tone="blue" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </StudentSurface>

      <StudentSurface>
        <h2 className="text-sm font-semibold text-[var(--student-blue)]">Current placement activity</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <ActivityColumn
            title="Registered drives"
            href={PLACEMENTS_MY_DRIVES}
            empty="You have not registered for a drive yet."
            items={registered.slice(0, 3).map((row) => ({
              key: row.drive_id,
              title: [row.company_name, row.title].filter(Boolean).join(" · "),
              chip: "Registered",
              tone: "blue" as const,
            }))}
          />
          <ActivityColumn
            title="Assessments"
            href={PLACEMENTS_MY_ASSESSMENTS}
            empty="You don't have any placement assessments yet."
            items={summary.assessments.slice(0, 3).map((row) => {
              const published = row.status === "RESULTS_PUBLISHED";
              const outcomeLabel = studentAssessmentOutcomeLabel(published, row.outcome);
              return {
                key: row.assessment_id,
                title: [row.company_name || row.drive_title, row.name].filter(Boolean).join(" · "),
                chip: outcomeLabel,
                tone:
                  published && row.outcome === "QUALIFIED"
                    ? ("blue" as const)
                    : published && row.outcome === "NOT_QUALIFIED"
                      ? ("red" as const)
                      : ("neutral" as const),
              };
            })}
          />
          <ActivityColumn
            title="Latest selection status"
            href={PLACEMENTS_MY_SELECTION_STATUS}
            empty="Your selection-stage updates will appear here when published."
            items={
              latestSelection
                ? [
                    {
                      key: latestSelection.stage_id,
                      title: [
                        latestSelection.company_name || latestSelection.drive_title,
                        latestSelection.display_name ||
                          PLACEMENT_SELECTION_STAGE_TYPE_LABELS[latestSelection.stage_type],
                      ]
                        .filter(Boolean)
                        .join(" · "),
                      chip: latestSelection.decision
                        ? selectionDecisionLabelForStage(
                            latestSelection.stage_type,
                            latestSelection.decision,
                          )
                        : "Pending",
                      tone: latestSelection.decision ? ("blue" as const) : ("red" as const),
                    },
                  ]
                : []
            }
          />
        </div>
      </StudentSurface>
    </StudentPaletteScope>
  );
}

function RailStat({
  label,
  value,
  emphasize = false,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
}) {
  return (
    <div
      className={
        emphasize
          ? "rounded-[20px] border border-[var(--student-red)]/15 bg-[var(--student-red-soft)] px-4 py-4"
          : "rounded-[20px] border border-[var(--student-border)] bg-[var(--student-white)] px-4 py-4 shadow-[0_8px_24px_rgba(16,42,67,0.04)]"
      }
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--student-muted)]">
        {label}
      </p>
      <p
        className={
          emphasize
            ? "mt-2 text-3xl font-semibold text-[var(--student-red)]"
            : "mt-2 text-3xl font-semibold text-[var(--student-blue)]"
        }
      >
        {value}
      </p>
    </div>
  );
}

function ActivityColumn({
  title,
  href,
  empty,
  items,
}: {
  title: string;
  href: string;
  empty: string;
  items: Array<{ key: string; title: string; chip: string; tone: "neutral" | "blue" | "red" }>;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--student-muted)]">
          {title}
        </h3>
        <Link
          href={href}
          className="text-xs font-semibold text-[var(--student-red)] hover:underline"
        >
          View
        </Link>
      </div>
      {items.length > 0 ? (
        <ul className="mt-3 space-y-3">
          {items.map((item) => (
            <li key={item.key} className="flex items-start justify-between gap-2">
              <span className="min-w-0 text-sm text-[var(--student-navy)]">{item.title}</span>
              <StudentChip label={item.chip} tone={item.tone} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-[var(--student-muted)]">{empty}</p>
      )}
    </div>
  );
}
