import { MoodPrivacyNotice } from "@/components/wellbeing/mood-privacy-notice";
import { STAFF_MOOD_OPTIONS } from "@/lib/wellbeing/mood-checkin";
import type { StaffMoodAggregateDay } from "@/server/services/wellbeing/mood-checkin";

export function StaffWellbeingDashboard({
  days,
  timeZone,
  fromDate,
  toDate,
  statusMessage,
}: {
  days: StaffMoodAggregateDay[];
  timeZone: string;
  fromDate: string;
  toDate: string;
  statusMessage?: string;
}) {
  const totals = days.reduce(
    (acc, day) => {
      acc.submitted += day.submittedCount;
      acc.skipped += day.skippedCount;
      acc.mood1 += day.mood1Count;
      acc.mood2 += day.mood2Count;
      acc.mood3 += day.mood3Count;
      acc.mood4 += day.mood4Count;
      acc.mood5 += day.mood5Count;
      return acc;
    },
    { submitted: 0, skipped: 0, mood1: 0, mood2: 0, mood3: 0, mood4: 0, mood5: 0 },
  );

  const moodCounts = [
    totals.mood1,
    totals.mood2,
    totals.mood3,
    totals.mood4,
    totals.mood5,
  ];
  const scored = moodCounts.reduce((sum, n) => sum + n, 0);
  const weighted =
    scored > 0
      ? (1 * totals.mood1 +
          2 * totals.mood2 +
          3 * totals.mood3 +
          4 * totals.mood4 +
          5 * totals.mood5) /
        scored
      : null;

  return (
    <div className="space-y-6">
      <MoodPrivacyNotice />
      <div className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] px-4 py-3 text-sm text-[var(--issm-ink)]">
        Aggregated participation only within the 30-day retention window. Individual responses are
        never listed here. Reporting timezone: {timeZone}. Range: {fromDate} → {toDate}.
      </div>

      {statusMessage ? (
        <p className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-sm">
          {statusMessage}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="Submitted responses" value={String(totals.submitted)} />
        <Metric label="Skipped" value={String(totals.skipped)} />
        <Metric
          label="Average mood (submitted)"
          value={weighted == null ? "—" : weighted.toFixed(2)}
        />
      </div>

      <div>
        <h2 className="text-sm font-bold text-[var(--issm-ink)]">Mood distribution</h2>
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {STAFF_MOOD_OPTIONS.map((option, index) => (
            <li
              key={option.score}
              className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-3 text-center"
            >
              <p className="text-xl" aria-hidden="true">
                {option.emoji}
              </p>
              <p className="text-xs font-semibold text-[var(--issm-ink)]">{option.label}</p>
              <p className="text-lg font-bold text-[var(--issm-ink)]">{moodCounts[index]}</p>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h2 className="text-sm font-bold text-[var(--issm-ink)]">Daily participation</h2>
        {days.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--issm-muted)]">No aggregated check-ins in this range.</p>
        ) : (
          <div className="mt-2 overflow-x-auto rounded-xl border border-[var(--issm-line)]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--issm-surface-muted)] text-[var(--issm-muted)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Date</th>
                  <th className="px-3 py-2 font-semibold">Submitted</th>
                  <th className="px-3 py-2 font-semibold">Skipped</th>
                  <th className="px-3 py-2 font-semibold">Avg mood</th>
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day.checkinDate} className="border-t border-[var(--issm-line)]">
                    <td className="px-3 py-2">{day.checkinDate}</td>
                    <td className="px-3 py-2">{day.submittedCount}</td>
                    <td className="px-3 py-2">{day.skippedCount}</td>
                    <td className="px-3 py-2">
                      {day.avgMood == null ? "—" : day.avgMood.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--issm-ink)]">{value}</p>
    </div>
  );
}
