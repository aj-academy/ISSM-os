"use client";

import type { FormDraftStatus } from "@/lib/drafts/types";

export function DraftSaveStatus({
  status,
  message,
  lastSavedAt,
}: {
  status: FormDraftStatus | "IDLE";
  message?: string | null;
  lastSavedAt?: string | null;
}) {
  if (status === "IDLE" && !message) return null;

  const label =
    status === "SAVING"
      ? "Saving…"
      : status === "SAVED"
        ? "Saved"
        : status === "OFFLINE"
          ? "Offline"
          : status === "SAVE_FAILED"
            ? "Save failed"
            : "Draft";

  const tone =
    status === "SAVE_FAILED"
      ? "text-red-700"
      : status === "OFFLINE"
        ? "text-amber-800"
        : status === "SAVED"
          ? "text-emerald-800"
          : "text-[var(--issm-muted)]";

  return (
    <p className={`m-0 text-[11px] font-medium ${tone}`} role="status" aria-live="polite">
      {label}
      {status === "SAVED" && lastSavedAt
        ? ` · ${new Date(lastSavedAt).toLocaleTimeString()}`
        : null}
      {message ? ` — ${message}` : null}
    </p>
  );
}
