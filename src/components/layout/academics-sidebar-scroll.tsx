"use client";

import { useEffect, useRef, type ReactNode } from "react";

const STORAGE_KEY = "issm:academics:sidebar-scroll";

/**
 * Persists Academics sidebar scroll across route remounts of IssmAppShell.
 * Saves on scroll (rAF), on nav pointerdown (before navigation), and on unmount.
 */
export function AcademicsSidebarScrollRegion({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const lastTop = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const persist = (top = lastTop.current) => {
      lastTop.current = top;
      try {
        sessionStorage.setItem(STORAGE_KEY, String(top));
      } catch {
        /* ignore */
      }
    };

    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      const top = raw ? Number(raw) : 0;
      if (Number.isFinite(top) && top > 0) {
        el.scrollTop = top;
        lastTop.current = top;
      }
    } catch {
      /* ignore storage failures */
    }

    const active = el.querySelector(".issm-nav-btn-active") as HTMLElement | null;
    if (active) {
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
      lastTop.current = el.scrollTop;
    }

    const onScroll = () => {
      lastTop.current = el.scrollTop;
      if (frame.current != null) return;
      frame.current = window.requestAnimationFrame(() => {
        frame.current = null;
        persist(el.scrollTop);
      });
    };

    /** Capture before Next.js navigates and remounts the shell. */
    const onNavIntent = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest("a.issm-nav-btn")) return;
      persist(el.scrollTop);
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("pointerdown", onNavIntent, true);
    el.addEventListener("click", onNavIntent, true);

    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointerdown", onNavIntent, true);
      el.removeEventListener("click", onNavIntent, true);
      if (frame.current != null) window.cancelAnimationFrame(frame.current);
      persist(el.isConnected ? el.scrollTop : lastTop.current);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain scrollbar-hidden"
      data-issm-sidebar-scroll="academics"
    >
      {children}
    </div>
  );
}
