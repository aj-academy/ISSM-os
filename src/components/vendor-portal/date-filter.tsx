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
    <form method="get" action={action} className="grid min-w-0 grid-cols-1 items-end gap-2 sm:flex sm:flex-wrap">
      <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold">
        Period
        <select
          name="preset"
          defaultValue={preset}
          className="h-11 w-full min-w-0 rounded-md border border-[#d7e0ea] bg-white px-2 sm:h-9 sm:w-auto"
        >
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold">
        From
        <input
          type="date"
          name="from"
          defaultValue={from?.slice(0, 10) ?? ""}
          className="h-11 w-full min-w-0 max-w-full rounded-md border border-[#d7e0ea] bg-white px-2 sm:h-9 sm:w-auto"
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold">
        To
        <input
          type="date"
          name="to"
          defaultValue={to?.slice(0, 10) ?? ""}
          className="h-11 w-full min-w-0 max-w-full rounded-md border border-[#d7e0ea] bg-white px-2 sm:h-9 sm:w-auto"
        />
      </label>
      <button
        type="submit"
        className="inline-flex h-11 items-center justify-center rounded-md bg-[var(--issm-navy)] px-3 text-xs font-semibold text-white sm:h-9"
      >
        Apply
      </button>
    </form>
  );
}
