import type { AssessmentSummaryCounts, AssessmentWorkspaceRole } from "@/lib/academic/assessment-ui";

export type SummaryCard = { label: string; value: number; note?: string };

function summaryCards(summary: AssessmentSummaryCounts, role: AssessmentWorkspaceRole): SummaryCard[] {
  if (role === "FACULTY") {
    return [
      { label: "My Assessments", value: summary.total },
      { label: "Upcoming", value: summary.upcoming },
      {
        label: "Completion Pending",
        value: summary.completionPending,
        note: "Scheduled past due — mark complete when ready",
      },
      { label: "Completed", value: summary.completed },
    ];
  }
  return [
    { label: "Total Assessments", value: summary.total },
    { label: "Draft", value: summary.draft },
    { label: "Upcoming", value: summary.upcoming, note: `${summary.scheduled} scheduled` },
    {
      label: "Completion Pending",
      value: summary.completionPending,
      note: "Scheduled past due",
    },
    { label: "Completed", value: summary.completed },
    { label: "Cancelled", value: summary.cancelled },
  ];
}

export function AssessmentSummaryCards({
  summary,
  role = "ACADEMIC_ADMIN",
}: {
  summary: AssessmentSummaryCounts;
  role?: AssessmentWorkspaceRole;
}) {
  return <AssessmentMetricCards cards={summaryCards(summary, role)} />;
}

export function AssessmentMetricCards({ cards }: { cards: SummaryCard[] }) {
  const columns =
    cards.length <= 3 ? "lg:grid-cols-3" : cards.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-5";
  return (
    <ul aria-label="Assessment summary" className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${columns}`}>
      {cards.map((card) => (
        <li key={card.label} className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
          <p className="text-[12px] text-[var(--issm-muted)]">{card.label}</p>
          <p className="text-[16px] font-semibold">{card.value}</p>
          {card.note ? <p className="text-[11px] text-[var(--issm-muted)]">{card.note}</p> : null}
        </li>
      ))}
    </ul>
  );
}
