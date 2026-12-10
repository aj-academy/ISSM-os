"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { AdmissionsAlertDialog } from "@/components/admissions/ui/alert-dialog";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function DateRangeDialogBody({
  open,
  onClose,
  from,
  to,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
}) {
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [alertOpen, setAlertOpen] = useState(false);

  const syncKey = open ? `${from}|${to}` : "";
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    if (open) {
      setDraftFrom(from);
      setDraftTo(to);
    }
  }

  function submit() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draftFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(draftTo)) {
      setAlertOpen(true);
      return;
    }
    if (draftTo < draftFrom) {
      setAlertOpen(true);
      return;
    }
    onApply(draftFrom, draftTo);
    onClose();
  }

  return (
    <>
      <AdmissionsModal
        open={open}
        onClose={onClose}
        title="Date range"
        description="Choose the admissions window. End date must be on or after the start date."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" size="sm" className="rounded-xl bg-[var(--issm-navy)]" onClick={submit}>
              Apply range
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-[12px] font-semibold text-[var(--issm-muted)]">
            Start date
            <input
              type="date"
              value={draftFrom}
              onChange={(event) => setDraftFrom(event.target.value)}
              className="h-10 rounded-xl border border-[var(--issm-line)] px-3 text-[13px] font-semibold text-[var(--issm-ink)]"
            />
          </label>
          <label className="grid gap-1.5 text-[12px] font-semibold text-[var(--issm-muted)]">
            End date
            <input
              type="date"
              value={draftTo}
              min={draftFrom || undefined}
              onChange={(event) => setDraftTo(event.target.value)}
              className={cn(
                "h-10 rounded-xl border px-3 text-[13px] font-semibold text-[var(--issm-ink)]",
                draftTo && draftFrom && draftTo < draftFrom
                  ? "border-[var(--issm-danger)] bg-[var(--issm-danger-soft)]"
                  : "border-[var(--issm-line)]",
              )}
            />
          </label>
        </div>
      </AdmissionsModal>

      <AdmissionsAlertDialog
        open={alertOpen}
        onClose={() => setAlertOpen(false)}
        title="Invalid date range"
        description="End date must be the same as or later than the start date."
        acknowledgeLabel="Got it"
      />
    </>
  );
}

export function DateRangeDialog({
  open,
  onClose,
  from,
  to,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
}) {
  if (!open) return null;
  return (
    <DateRangeDialogBody
      key={`${from}|${to}|${open ? "1" : "0"}`}
      open={open}
      onClose={onClose}
      from={from}
      to={to}
      onApply={onApply}
    />
  );
}

/** ISO YYYY-MM-DD → DD/MM/YYYY */
function formatSlashDate(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function DateRangeTrigger({
  from,
  to,
  disabled,
  onClick,
  className,
}: {
  from: string;
  to: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={`Date range ${formatSlashDate(from)} to ${formatSlashDate(to)}`}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-[2px] border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-navy)] bg-[var(--issm-surface)] px-3 text-[12px] font-semibold text-[var(--issm-ink)] shadow-[var(--issm-shadow-soft)] transition hover:border-[var(--issm-navy)]/40",
        className,
      )}
    >
      <span
        className="inline-flex h-7 w-7 items-center justify-center rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-navy)]"
        aria-hidden
      >
        <CalendarRange className="h-3.5 w-3.5" />
      </span>
      <span className="tabular-nums tracking-tight">
        {formatSlashDate(from)} – {formatSlashDate(to)}
      </span>
    </button>
  );
}
