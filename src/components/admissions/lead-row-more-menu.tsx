"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { deleteLeadAction } from "@/server/actions/admissions-leads";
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
}: {
  leadId: string;
  leadLabel: string;
  institutionId: string;
  status: AdmissionLeadStatus;
  canManageLeads: boolean;
  convertedApplicationId: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const canDelete =
    canManageLeads && ADMISSION_LEAD_TRANSITIONS[status]?.includes("CLOSED");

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

  function handleDelete() {
    const confirmed = window.confirm(
      `Delete lead "${leadLabel}" from active queues?\n\nDeleted leads are retained for Super Admin review. Converted leads cannot be deleted.`,
    );
    if (!confirmed) return;
    setError(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", leadId);
      formData.set("institutionId", institutionId);
      const result = await deleteLeadAction(formData);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="cursor-pointer rounded border border-[var(--issm-line)] px-2 py-1 text-[11px] font-semibold text-[var(--issm-navy)]"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        More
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
                    disabled={pending}
                    className="block w-full rounded px-2 py-1.5 text-left text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    onClick={handleDelete}
                  >
                    {pending ? "Deleting…" : "Delete"}
                  </button>
                </>
              ) : null}
              {error ? (
                <p className="m-0 px-2 py-1 text-[11px] text-red-700" role="alert">
                  {error}
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
