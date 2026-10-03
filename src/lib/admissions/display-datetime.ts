/**
 * Deterministic admissions datetime display (Asia/Kolkata).
 * Avoids SSR/client hydration mismatches from locale-dependent Intl strings.
 */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const KOLKATA_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function partsMap(date: Date) {
  const map: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of KOLKATA_PARTS.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return map;
}

export function formatAdmissionDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = partsMap(date);
  const day = parts.day ?? "—";
  const monthIdx = Number(parts.month ?? "0") - 1;
  const month = MONTHS[monthIdx] ?? "—";
  const year = parts.year ?? "—";
  // Some ICU builds emit "24" for midnight with hour12:false; normalize for SSR/client parity.
  const hourRaw = parts.hour ?? "00";
  const hour = hourRaw === "24" ? "00" : hourRaw.padStart(2, "0");
  const minute = (parts.minute ?? "00").padStart(2, "0");
  return `${day} ${month} ${year}, ${hour}:${minute}`;
}
