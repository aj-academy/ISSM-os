import { STAFF_MOOD_PRIVACY_NOTICE } from "@/lib/wellbeing/mood-checkin";

export function MoodPrivacyNotice({ className }: { className?: string }) {
  return (
    <p
      className={
        className ??
        "rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] px-3 py-2 text-xs leading-relaxed text-[var(--issm-muted)]"
      }
      role="note"
    >
      {STAFF_MOOD_PRIVACY_NOTICE}
    </p>
  );
}
