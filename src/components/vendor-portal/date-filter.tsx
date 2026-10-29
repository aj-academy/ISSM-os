import type { VendorPortalDatePreset } from "@/types/vendor-portal";

const PRESETS: Array<{ value: VendorPortalDatePreset; label: string }> = [
  { value: "TODAY", label: "Today" },
  { value: "LAST_7_DAYS", label: "7 Days" },
  { value: "LAST_30_DAYS", label: "30 Days" },
  { value: "THIS_MONTH", label: "This Month" },
  { value: "CUSTOM", label: "Custom" },
  { value: "ALL_TIME", label: "All Time" },
];

export function VendorDateFilter({
  action,
  preset,
  from,
  to,
}: {
  action: string;
  preset: string;
  from?: string | null;
  to?: string | null;
}) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-2">
      <label className="text-xs font-semibold">
        Period
        <select
          name="preset"
          defaultValue={preset}
          className="ml-2 h-9 rounded-md border border-[#d7e0ea] bg-white px-2"
        >
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs font-semibold">
        From
        <input
          type="date"
          name="from"
          defaultValue={from?.slice(0, 10) ?? ""}
          className="ml-2 h-9 rounded-md border border-[#d7e0ea] bg-white px-2"
        />
      </label>
      <label className="text-xs font-semibold">
        To
        <input
          type="date"
          name="to"
          defaultValue={to?.slice(0, 10) ?? ""}
          className="ml-2 h-9 rounded-md border border-[#d7e0ea] bg-white px-2"
        />
      </label>
      <button
        type="submit"
        className="h-9 rounded-md bg-[var(--issm-navy)] px-3 text-xs font-semibold text-white"
      >
        Apply
      </button>
    </form>
  );
}
