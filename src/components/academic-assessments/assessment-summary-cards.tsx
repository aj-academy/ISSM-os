import type { AssessmentSummaryCounts } from "@/lib/academic/assessment-ui";

export function AssessmentSummaryCards({ summary }: { summary: AssessmentSummaryCounts }) {
  const cards: Array<{ label: string; value: number; note?: string }> = [
    { label: "Total Assessments", value: summary.total },
    { label: "Draft", value: summary.draft },
    { label: "Scheduled / Upcoming", value: summary.scheduled, note: `${summary.upcoming} upcoming` },
    { label: "Completed", value: summary.completed },
    { label: "Cancelled", value: summary.cancelled },
  ];
  return (
    <ul
      aria-label="Assessment summary"
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
    >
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
