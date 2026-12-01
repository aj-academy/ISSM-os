"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { deleteLeadAction } from "@/server/actions/admissions-leads";
import {
  ADMISSION_LEAD_ARCHIVE_REASON_LABELS,
  ADMISSION_LEAD_ARCHIVE_REASONS,
  type AdmissionLeadArchiveReason,
} from "@/lib/validation/admissions";
import {
  ADMISSION_LEAD_TRANSITIONS,
  type AdmissionLeadStatus,
} from "@/types/admissions";

/**
 * Row overflow menu that portals above scroll/clipping table containers.
 */
export function LeadRowMoreMenu({
  leadId,
  leadLabel,
  institutionId,
  status,
  canManageLeads,
  convertedApplicationId,
  onArchived,
}: {
  leadId: string;
  leadLabel: string;
  institutionId: string;
  status: AdmissionLeadStatus;
  canManageLeads: boolean;
  convertedApplicationId: string | null;
  /** Prefer soft desk reload over full RSC refresh when provided. */
  onArchived?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [reason, setReason] = useState<AdmissionLeadArchiveReason | "">("");
  const [reasonNotes, setReasonNotes] = useState("");
  const [pending, startTransition] = useTransition();
  const { report } = useGuardedMutation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const canArchive =
    canManageLeads &&
    !convertedApplicationId &&
    ADMISSION_LEAD_TRANSITIONS[status]?.includes("CLOSED");

  useEffect(() => {
    if (!open) return;

    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuHeight = menuRef.current?.offsetHeight ?? 160;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < menuHeight + 8 ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4;
      setCoords({
        top,
        right: window.innerWidth - rect.right,
      });
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function openArchiveDialog() {
    setOpen(false);
    setError(null);
    setReason("");
    setReasonNotes("");
    setArchiveOpen(true);
  }

  function handleArchive() {
    if (reason === "OTHER" && !reasonNotes.trim()) {
      setError("Add a short note when choosing Other.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", leadId);
      formData.set("institutionId", institutionId);
      if (reason) formData.set("reason", reason);
      if (reasonNotes.trim()) formData.set("reasonNotes", reasonNotes.trim());
      const result = await deleteLeadAction(formData);
      if (!result.ok) {
        setError(result.message);
        report({ ok: false, message: result.message });
        return;
      }
      report({ ok: true, message: "Lead archived." });
      setArchiveOpen(false);
      if (onArchived) {
        await onArchived();
      } else {
        router.refresh();
      }
    });
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-[#c93656]/35 bg-white text-[#c93656] hover:bg-[#c93656]/10"
        aria-label="More actions"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              className="fixed z-[80] min-w-[10rem] rounded border border-[var(--issm-line)] bg-white p-1 shadow-md"
              style={{ top: coords.top, right: coords.right }}
            >
              <Link
                role="menuitem"
                href={`/admissions/leads/${leadId}`}
                className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                onClick={() => setOpen(false)}
              >
                Full page
              </Link>
              <Link
                role="menuitem"
                href={`/admissions/leads/${leadId}#lead-followups`}
                className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                onClick={() => setOpen(false)}
              >
                Follow-up
              </Link>
              {convertedApplicationId ? (
                <Link
                  role="menuitem"
                  href={`/admissions/applications/${convertedApplicationId}`}
                  className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                  onClick={() => setOpen(false)}
                >
                  Application
                </Link>
              ) : (
                <Link
                  role="menuitem"
                  href={`/admissions/leads/${leadId}#lead-convert`}
                  className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                  onClick={() => setOpen(false)}
                >
                  Convert
                </Link>
              )}
              {canArchive ? (
                <>
                  <div className="my-1 border-t border-[var(--issm-line)]" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={pending}
                    className="block w-full rounded px-2 py-1.5 text-left text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    onClick={openArchiveDialog}
                  >
                    Archive
                  </button>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
      {archiveOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"
              role="presentation"
              onClick={() => (!pending ? setArchiveOpen(false) : undefined)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={`archive-lead-${leadId}`}
                className="w-full max-w-md rounded border border-[var(--issm-line)] bg-white p-4 shadow-lg"
                onClick={(event) => event.stopPropagation()}
              >
                <h2 id={`archive-lead-${leadId}`} className="m-0 text-base font-semibold text-[var(--issm-navy)]">
                  Archive this lead?
                </h2>
                <p className="mt-2 text-sm text-[var(--issm-muted)]">
                  <strong className="text-[var(--issm-navy)]">{leadLabel}</strong> will be removed from
                  active Admissions views. A Super Admin can restore it later from Trash &amp; Recovery.
                </p>
                <label className="mt-3 block text-xs font-semibold text-[var(--issm-navy)]">
                  Reason (optional)
                  <select
                    className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
                    value={reason}
                    onChange={(event) =>
                      setReason(event.target.value as AdmissionLeadArchiveReason | "")
                    }
                    disabled={pending}
                  >
                    <option value="">Select a reason</option>
                    {ADMISSION_LEAD_ARCHIVE_REASONS.map((value) => (
                      <option key={value} value={value}>
                        {ADMISSION_LEAD_ARCHIVE_REASON_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </label>
                {reason === "OTHER" || reasonNotes ? (
                  <label className="mt-3 block text-xs font-semibold text-[var(--issm-navy)]">
                    Notes{reason === "OTHER" ? " (required)" : ""}
                    <textarea
                      className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
                      rows={2}
                      value={reasonNotes}
                      onChange={(event) => setReasonNotes(event.target.value)}
                      disabled={pending}
                      maxLength={500}
                    />
                  </label>
                ) : null}
                {error ? (
                  <p className="mt-2 text-xs text-red-700" role="alert">
                    {error}
                  </p>
                ) : null}
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    className="rounded border border-[var(--issm-line)] px-3 py-1.5 text-xs font-semibold"
                    disabled={pending}
                    onClick={() => setArchiveOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="rounded bg-[var(--issm-navy)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                    disabled={pending}
                    onClick={handleArchive}
                  >
                    <IssmPendingLabel pending={pending} label="Archiving…">Archive</IssmPendingLabel>
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
