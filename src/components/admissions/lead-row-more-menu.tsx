"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { LeadDeleteDialog } from "@/components/admissions/lead-delete-dialog";
import type { AdmissionLeadStatus } from "@/types/admissions";

/**
 * Row overflow menu that portals above scroll/clipping table containers.
 */
export function LeadRowMoreMenu({
  leadId,
  leadLabel,
  institutionId,
  status: _status,
  canManageLeads,
  convertedApplicationId,
  onArchived,
  showLabel = false,
}: {
  leadId: string;
  leadLabel: string;
  institutionId: string;
  status: AdmissionLeadStatus;
  canManageLeads: boolean;
  convertedApplicationId: string | null;
  /** Prefer soft desk reload over full RSC refresh when provided. */
  onArchived?: () => void | Promise<void>;
  /** When true, render icon + "More" text (mobile cards). */
  showLabel?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { report } = useGuardedMutation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const canDelete = canManageLeads && !convertedApplicationId;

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

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={
          showLabel
            ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded border border-[#c93656]/35 bg-white px-3 text-[12px] font-semibold text-[#c93656] hover:bg-[#c93656]/10"
            : "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-[#c93656]/35 bg-white text-[#c93656] hover:bg-[#c93656]/10"
        }
        aria-label="More actions"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
        {showLabel ? <span>More</span> : null}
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
              {canDelete ? (
                <>
                  <div className="my-1 border-t border-[var(--issm-line)]" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="block w-full rounded px-2 py-1.5 text-left text-xs font-semibold text-red-700 hover:bg-red-50"
                    onClick={() => {
                      setOpen(false);
                      setDeleteOpen(true);
                    }}
                  >
                    Delete
                  </button>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
      <LeadDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        institutionId={institutionId}
        mode="single"
        leadId={leadId}
        leadLabel={leadLabel}
        onSuccess={async (message) => {
          report({ ok: true, message });
          if (onArchived) {
            await onArchived();
          } else {
            router.refresh();
          }
        }}
      />
    </>
  );
}