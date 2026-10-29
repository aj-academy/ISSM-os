import type { VendorPortalKpis } from "@/types/vendor-portal";

const CARDS: Array<{ key: keyof VendorPortalKpis; label: string; suffix?: string }> = [
  { key: "totalLeads", label: "Total Leads Submitted" },
  { key: "duplicates", label: "Duplicates" },
  { key: "admissionsConfirmed", label: "Admission Confirmed" },
  { key: "leadsThisMonth", label: "Leads This Month" },
];

export function VendorKpiGrid({ kpis }: { kpis: VendorPortalKpis }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {CARDS.map((card) => (
        <div
          key={card.key}
          className="rounded-xl border border-[#d7e0ea] bg-white px-4 py-3 shadow-[0_1px_0_rgba(16,24,40,0.04)]"
        >
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
            {card.label}
          </p>
          <p className="m-0 mt-2 text-2xl font-bold text-[var(--issm-navy)]">
            {kpis[card.key]}
            {card.suffix ?? ""}
          </p>
        </div>
      ))}
    </div>
  );
}
