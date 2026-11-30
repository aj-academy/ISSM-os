import Link from "next/link";
import { MoodPrivacyNotice } from "@/components/wellbeing/mood-privacy-notice";
import { staffMoodOptionFor, type StaffMoodScore } from "@/lib/wellbeing/mood-checkin";
import type { StaffMoodHistoryItem } from "@/server/services/wellbeing/mood-checkin";
import { formatDisplayDate } from "@/lib/datetime/display-format";


export function MoodCheckinHistory({
  items,
  timeZone,
  statusMessage,
}: {
  items: StaffMoodHistoryItem[];
  timeZone: string;
  statusMessage?: string;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--issm-ink)]">My wellbeing check-ins</h1>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Private history for your account only (last 30 days). Dates use {timeZone}.
        </p>
      </div>
      <MoodPrivacyNotice />

      {statusMessage ? (
        <p className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] px-3 py-2 text-sm text-[var(--issm-ink)]">
          {statusMessage}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">No check-ins recorded yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--issm-line)] rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)]">
          {items.map((item) => {
            const option =
              item.moodScore != null ? staffMoodOptionFor(item.moodScore as StaffMoodScore) : null;
            return (
              <li key={item.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-[var(--issm-ink)]">{item.checkinDate}</p>
                  {item.responseStatus === "SKIPPED" ? (
                    <p className="text-sm text-[var(--issm-muted)]">Skipped</p>
                  ) : (
                    <p className="text-sm text-[var(--issm-ink)]">
                      <span aria-hidden="true">{option?.emoji} </span>
                      {option?.label ?? "Submitted"}
                    </p>
                  )}
                  {item.comment ? (
                    <p className="mt-1 text-sm text-[var(--issm-muted)]">{item.comment}</p>
                  ) : null}
                </div>
                <p className="text-xs text-[var(--issm-muted)]">
                  {formatDisplayDate(item.createdAt, { timeZone: timeZone })}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-sm">
        <Link href="/" className="font-semibold text-[var(--issm-brand)] underline-offset-2 hover:underline">
          Back to workspace
        </Link>
      </p>
    </div>
  );
}
