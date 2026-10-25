"use client";

import {
  ADMISSION_DISCUSSION_INTEREST_LABELS,
  ADMISSION_DISCUSSION_INTEREST_LEVELS,
  canonicalDiscussionInterest,
  isCanonicalDiscussionInterest,
} from "@/lib/admissions/discussion-notes";

const selectClass =
  "h-10 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm";

export function DiscussionInterestSelect({
  id,
  defaultValue,
}: {
  id: string;
  defaultValue: string | null;
}) {
  const current = defaultValue?.trim() ?? "";
  const canonical = canonicalDiscussionInterest(current);
  const selected = isCanonicalDiscussionInterest(canonical) ? canonical : current;

  return (
    <select id={id} name="interestLevel" defaultValue={selected} className={selectClass}>
      <option value="">Select interest</option>
      {ADMISSION_DISCUSSION_INTEREST_LEVELS.map((level) => (
        <option key={level} value={level}>
          {ADMISSION_DISCUSSION_INTEREST_LABELS[level]}
        </option>
      ))}
      {current && !isCanonicalDiscussionInterest(canonical) ? (
        <option value={current}>{current}</option>
      ) : null}
    </select>
  );
}
