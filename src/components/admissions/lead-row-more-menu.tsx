"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Row overflow menu that portals above scroll/clipping table containers.
 */
export function LeadRowMoreMenu({
  leadId,
  convertedApplicationId,
}: {
  leadId: string;
  convertedApplicationId: string | null;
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
      const menuHeight = menuRef.current?.offsetHeight ?? 120;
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
              className="fixed z-[80] min-w-[9rem] rounded border border-[var(--issm-line)] bg-white p-1 shadow-md"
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
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
