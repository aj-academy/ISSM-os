"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EllipsisVertical } from "lucide-react";
import {
  PLACEMENT_MORE_MENU_OPEN_EVENT,
  clampMenuToViewport,
  nextPlacementMoreMenuOpen,
  type PlacementMoreMenuSignal,
} from "@/lib/placement/more-menu";
import { cn } from "@/lib/utils";

/** One menu icon for secondary Placement row actions. */
export function PlacementMoreMenu({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const apply = useCallback((signal: PlacementMoreMenuSignal) => {
    setOpen((current) => nextPlacementMoreMenuOpen(current, signal));
  }, []);

  function openThis() {
    window.dispatchEvent(new CustomEvent(PLACEMENT_MORE_MENU_OPEN_EVENT, { detail: menuId }));
    setOpen(true);
  }

  function toggle() {
    if (open) apply("toggle");
    else openThis();
  }

  useEffect(() => {
    function onOther(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      if (detail !== menuId) apply("other-menu");
    }
    window.addEventListener(PLACEMENT_MORE_MENU_OPEN_EVENT, onOther);
    return () => window.removeEventListener(PLACEMENT_MORE_MENU_OPEN_EVENT, onOther);
  }, [apply, menuId]);

  useLayoutEffect(() => {
    if (!open) return;

    function place() {
      const button = buttonRef.current;
      const panel = panelRef.current;
      if (!button || !panel) return;
      const anchor = button.getBoundingClientRect();
      const menu = panel.getBoundingClientRect();
      setCoords(
        clampMenuToViewport(
          anchor,
          { width: menu.width, height: menu.height },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
    }

    place();
    panelRef.current?.querySelector<HTMLElement>("[role='menuitem'], button, a")?.focus();

    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      apply("outside-pointer");
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        apply("escape");
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = panelRef.current?.querySelectorAll<HTMLElement>("[role='menuitem'], button, a");
      if (!items?.length) return;
      event.preventDefault();
      const list = [...items];
      const index = list.indexOf(document.activeElement as HTMLElement);
      const nextIndex =
        event.key === "ArrowDown" ? (index + 1) % list.length : (index - 1 + list.length) % list.length;
      list[nextIndex]?.focus();
    }

    function onDialogToggle(event: Event) {
      const target = event.target;
      if (target instanceof HTMLDialogElement && target.open) apply("modal-open");
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("toggle", onDialogToggle, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const observer = new MutationObserver((records) => {
      const openedDialog = records.some((record) => {
        if (record.type === "attributes" && record.target instanceof HTMLDialogElement && record.target.open) {
          return true;
        }
        return [...record.addedNodes].some(
          (node) => node instanceof HTMLDialogElement && node.open,
        );
      });
      if (openedDialog) apply("modal-open");
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });

    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("toggle", onDialogToggle, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      observer.disconnect();
    };
  }, [apply, open]);

  const panel =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={panelRef}
            id={menuId}
            role="menu"
            aria-label={label}
            data-placement-more-menu=""
            className={cn(
              "fixed z-50 flex min-w-[11rem] max-w-[calc(100vw-1rem)] flex-col gap-1 rounded-md",
              "border border-[var(--issm-line)] bg-white p-1 shadow-[0_12px_40px_rgba(16,20,28,0.12)]",
              "[&_a]:flex [&_a]:min-h-11 [&_a]:w-full [&_a]:items-center [&_a]:rounded-md [&_a]:px-2 [&_a]:text-left [&_a]:text-sm",
              "[&_button]:flex [&_button]:min-h-11 [&_button]:w-full [&_button]:items-center [&_button]:rounded-md [&_button]:px-2 [&_button]:text-left [&_button]:text-sm",
              "[&_a:hover]:bg-[var(--issm-bg)] [&_button:hover]:bg-[var(--issm-bg)]",
              "[&_a:focus-visible]:outline-none [&_a:focus-visible]:ring-2 [&_a:focus-visible]:ring-[var(--issm-brand)]",
              "[&_button:focus-visible]:outline-none [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-[var(--issm-brand)]",
              coords ? "" : "invisible",
            )}
            style={coords ? { top: coords.top, left: coords.left } : { top: 0, left: 0 }}
            onClickCapture={(event) => {
              const target = event.target;
              if (!(target instanceof Element)) return;
              if (target.closest("button, a, [role='menuitem']")) apply("item-activate");
            }}
          >
            {children}
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        className={cn(
          "inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md",
          "border border-input text-[var(--issm-navy)]",
          "hover:bg-[var(--issm-bg)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
          "touch-manipulation",
        )}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title="More actions"
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            openThis();
          }
        }}
      >
        <EllipsisVertical className="h-4 w-4" aria-hidden />
      </button>
      {panel}
    </div>
  );
}
