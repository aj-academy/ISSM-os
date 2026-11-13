"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import type { AdmissionMetTestStatus } from "@/lib/admissions/met-tests";

export type AssessmentLibraryMenuAction =
  | "about"
  | "duplicate"
  | "activate"
  | "deactivate"
  | "archive"
  | "delete";

/**
 * Compact three-dot overflow for Assessment Library rows/cards.
 * Portals above scroll/clipping table containers (same pattern as team/leads).
 */
export function AssessmentLibraryMoreMenu({
  testId,
  title,
  status,
  assigned,
  canManage,
  onAction,
}: {
  testId: string;
  title: string;
  status: AdmissionMetTestStatus;
  assigned: number;
  canManage: boolean;
  onAction: (action: AssessmentLibraryMenuAction) => void;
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
      const menuHeight = menuRef.current?.offsetHeight ?? 220;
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

  const editHref = `/admissions/applications/met-tests/${testId}`;
  const editLabel = status === "DRAFT" ? "Edit draft" : "Preview";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--issm-line)] text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
        aria-label={`More actions for ${title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
        <span className="sr-only">More actions</span>
      </button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              className="fixed z-[80] min-w-[11rem] rounded-md border border-[var(--issm-line)] bg-white p-1 shadow-md"
              style={{ top: coords.top, right: coords.right }}
            >
              <button
                type="button"
                role="menuitem"
                className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                onClick={() => {
                  setOpen(false);
                  onAction("about");
                }}
              >
                About
              </button>
              <Link
                role="menuitem"
                href={editHref}
                className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                onClick={() => setOpen(false)}
              >
                {editLabel}
              </Link>
              {status === "PUBLISHED" ? (
                <Link
                  role="menuitem"
                  href="/admissions/applications"
                  className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                  onClick={() => setOpen(false)}
                >
                  Assign
                </Link>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  disabled
                  title="Activate or publish before assigning"
                  className="block w-full rounded px-2 py-1.5 text-left text-xs text-[var(--issm-muted)] opacity-60"
                >
                  Assign
                </button>
              )}
              {canManage ? (
                <>
                  <div className="my-1 border-t border-[var(--issm-line)]" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                    onClick={() => {
                      setOpen(false);
                      onAction("duplicate");
                    }}
                  >
                    Duplicate
                  </button>
                  {status === "PUBLISHED" ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                      onClick={() => {
                        setOpen(false);
                        onAction("deactivate");
                      }}
                    >
                      Deactivate
                    </button>
                  ) : null}
                  {status === "INACTIVE" ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                      onClick={() => {
                        setOpen(false);
                        onAction("activate");
                      }}
                    >
                      Activate
                    </button>
                  ) : null}
                  {status !== "ARCHIVED" ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--issm-bg)]"
                      onClick={() => {
                        setOpen(false);
                        onAction("archive");
                      }}
                    >
                      Archive
                    </button>
                  ) : null}
                  {status === "DRAFT" && assigned === 0 ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="block w-full rounded px-2 py-1.5 text-left text-xs font-semibold text-red-700 hover:bg-red-50"
                      onClick={() => {
                        setOpen(false);
                        onAction("delete");
                      }}
                    >
                      Delete
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
