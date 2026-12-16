"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

export type ApplicationDetailMoreAction =
  | "complete-application"
  | "change-university"
  | "cancel-application"
  | "journey"
  | "history"
  | "manage-stage"
  | "email"
  | "custom-email"
  | "documents";

/**
 * Compact overflow menu for Application Detail secondary actions.
 * Portals above clipping containers (same pattern as leads / assessment library).
 */
export function ApplicationDetailMoreMenu({
  applicantHref,
  canCompleteDraft = false,
  canChangeUniversity = false,
  canCancelApplication = false,
  canSendEmail,
  canWriteCustomEmail,
  canManageStages,
  onAction,
}: {
  applicantHref: string;
  canCompleteDraft?: boolean;
  canChangeUniversity?: boolean;
  canCancelApplication?: boolean;
  canSendEmail: boolean;
  canWriteCustomEmail: boolean;
  canManageStages: boolean;
  onAction: (action: ApplicationDetailMoreAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuHeight = menuRef.current?.offsetHeight ?? 240;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < menuHeight + 8 ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4;
      setCoords({ top, right: window.innerWidth - rect.right });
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

  function run(action: ApplicationDetailMoreAction) {
    setOpen(false);
    onAction(action);
  }

  const itemClass =
    "flex w-full items-center px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--issm-line)] text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
        aria-label="More application actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
        <span className="sr-only">More</span>
      </button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label="Application secondary actions"
              className="fixed z-[90] min-w-[12.5rem] overflow-hidden rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] py-1 shadow-lg"
              style={{ top: coords.top, right: coords.right }}
            >
              {canCompleteDraft ? (
                <button
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => run("complete-application")}
                >
                  Edit &amp; submit draft
                </button>
              ) : null}
              {canChangeUniversity ? (
                <button
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => run("change-university")}
                >
                  Change awarding university
                </button>
              ) : null}
              {canCompleteDraft || canChangeUniversity ? (
                <div className="my-1 border-t border-[var(--issm-line)]" role="separator" />
              ) : null}
              <button type="button" role="menuitem" className={itemClass} onClick={() => run("journey")}>
                View journey
              </button>
              <button type="button" role="menuitem" className={itemClass} onClick={() => run("history")}>
                View history
              </button>
              <button type="button" role="menuitem" className={itemClass} onClick={() => run("documents")}>
                Documents
              </button>
              {canManageStages ? (
                <button
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => run("manage-stage")}
                >
                  Manage stage
                </button>
              ) : null}
              {canSendEmail ? (
                <button type="button" role="menuitem" className={itemClass} onClick={() => run("email")}>
                  Email applicant
                </button>
              ) : null}
              {canWriteCustomEmail ? (
                <button
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => run("custom-email")}
                >
                  Custom email
                </button>
              ) : null}
              {canCancelApplication ? (
                <>
                  <div className="my-1 border-t border-[var(--issm-line)]" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
                    onClick={() => run("cancel-application")}
                  >
                    Cancel application
                  </button>
                </>
              ) : null}
              <div className="my-1 border-t border-[var(--issm-line)]" role="separator" />
              <Link
                href={applicantHref}
                role="menuitem"
                className={itemClass}
                onClick={() => setOpen(false)}
              >
                Applicant profile
              </Link>
              <Link
                href="/admissions/applications"
                role="menuitem"
                className={itemClass}
                onClick={() => setOpen(false)}
              >
                All applications
              </Link>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
