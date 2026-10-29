import type { VendorPortalDatePreset } from "@/types/vendor-portal";

export type VendorPortalDateRange = {
  from: string | null;
  to: string | null;
  preset: VendorPortalDatePreset;
};

function startOfDayIso(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.toISOString();
}

function endOfDayIso(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x.toISOString();
}

export function resolveVendorPortalDateRange(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
}): VendorPortalDateRange {
  const presetRaw = (input.preset ?? "LAST_30_DAYS").toUpperCase();
  const preset = (
    [
      "TODAY",
      "LAST_7_DAYS",
      "LAST_30_DAYS",
      "THIS_MONTH",
      "CUSTOM",
      "ALL_TIME",
    ] as const
  ).includes(presetRaw as VendorPortalDatePreset)
    ? (presetRaw as VendorPortalDatePreset)
    : "LAST_30_DAYS";

  const now = new Date();

  if (preset === "ALL_TIME") {
    return { preset, from: null, to: null };
  }
  if (preset === "CUSTOM") {
    return {
      preset,
      from: input.from?.trim() ? new Date(input.from).toISOString() : null,
      to: input.to?.trim() ? new Date(input.to).toISOString() : null,
    };
  }
  if (preset === "TODAY") {
    return { preset, from: startOfDayIso(now), to: endOfDayIso(now) };
  }
  if (preset === "THIS_MONTH") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { preset, from: startOfDayIso(start), to: endOfDayIso(now) };
  }
  if (preset === "LAST_7_DAYS") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { preset, from: startOfDayIso(start), to: endOfDayIso(now) };
  }
  // LAST_30_DAYS default
  const start = new Date(now);
  start.setDate(start.getDate() - 29);
  return { preset: "LAST_30_DAYS", from: startOfDayIso(start), to: endOfDayIso(now) };
}

type ReceivedAtFilterable<T> = {
  gte: (column: string, value: string) => T;
  lte: (column: string, value: string) => T;
};

export function applyReceivedAtFilter<T extends ReceivedAtFilterable<T>>(
  query: T,
  range: VendorPortalDateRange,
): T {
  let q = query;
  if (range.from) q = q.gte("received_at", range.from);
  if (range.to) q = q.lte("received_at", range.to);
  return q;
}
