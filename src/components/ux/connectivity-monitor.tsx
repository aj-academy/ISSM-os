"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import { CloudOff, Wifi, WifiOff } from "lucide-react";
import { IssmSpinner } from "@/components/ux/issm-loader";
import { UploadProgressDock } from "@/components/ux/upload-progress-dock";
import {
  checkApplicationHealth,
  connectivityModalOpen,
  INITIAL_CONNECTIVITY_STATE,
  reduceConnectivity,
  type ConnectivityState,
} from "@/lib/ux/connectivity";
import { installUploadProgressTransport } from "@/lib/uploads/xhr-form-upload";

const HEALTH_TIMEOUT_MS = 10_000;
const INITIAL_HEALTH_RETRY_DELAY_MS = 500;
const RESTORED_DISMISS_MS = 2800;

function copyFor(state: ConnectivityState): { title: string; message: string } {
  if (state.phase === "restored") {
    return {
      title: "Connection restored",
      message: "You're back online. You can continue your work.",
    };
  }
  if (state.phase === "unreachable") {
    return {
      title: "ISSM is unreachable",
      message:
        "Your browser is online, but ISSM did not respond. This is not a general internet outage. Nothing on this page was cleared.",
    };
  }
  if (state.phase === "verifying" && state.reason === "health") {
    return {
      title: "ISSM is unreachable",
      message: "Checking whether ISSM is responding. This page and your unsaved entries are unchanged.",
    };
  }
  return {
    title: "You're offline",
    message: "Your internet connection is unavailable. Reconnecting automatically.",
  };
}

export function ConnectivityMonitor() {
  const [state, setState] = useState<ConnectivityState>(INITIAL_CONNECTIVITY_STATE);
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const savedFocus = useRef<HTMLElement | null>(null);
  const generation = useRef(0);
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => installUploadProgressTransport(), []);

  useEffect(() => {
    const modalOpen = connectivityModalOpen(state.phase);
    if (modalOpen && !savedFocus.current) {
      savedFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      panelRef.current?.focus();
    }
    if (!modalOpen && savedFocus.current) {
      savedFocus.current.focus?.();
      savedFocus.current = null;
    }
    if (!modalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = [
        ...panelRef.current.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea"),
      ].filter((node) => !node.hasAttribute("disabled"));
      if (focusable.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state.phase]);

  useEffect(() => {
    if (state.phase !== "restored") return;
    const timer = window.setTimeout(() => {
      setState((current) => reduceConnectivity(current, { type: "dismiss-restored" }));
    }, RESTORED_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [state.phase]);

  useLayoutEffect(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      // Browser connectivity is external. Updating before paint avoids a hydration mismatch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState((current) => reduceConnectivity(current, { type: "browser-offline" }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const probes = new Set<AbortController>();
    let retryDelayTimer: number | null = null;

    const verify = (initial: boolean, allowInitialRetry = initial) => {
      const token = ++generation.current;
      const probe = new AbortController();
      probes.add(probe);
      const timeout = window.setTimeout(() => probe.abort(), HEALTH_TIMEOUT_MS);
      void checkApplicationHealth(probe.signal).then((result) => {
        window.clearTimeout(timeout);
        probes.delete(probe);
        if (!active || token !== generation.current) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          setState((current) => reduceConnectivity(current, { type: "browser-offline" }));
          return;
        }
        if (result !== "ok" && initial && allowInitialRetry) {
          // One quiet retry avoids blocking login/app pages with a modal during a cold-start blip.
          retryDelayTimer = window.setTimeout(() => {
            retryDelayTimer = null;
            if (!active || token !== generation.current) return;
            verify(true, false);
          }, INITIAL_HEALTH_RETRY_DELAY_MS);
          return;
        }
        setState((current) =>
          reduceConnectivity(current, result === "ok" ? { type: "health-ok", initial } : { type: "health-failed", initial }),
        );
      });
    };

    if (typeof navigator === "undefined" || navigator.onLine) verify(true);

    const onOffline = () => {
      generation.current += 1;
      if (retryDelayTimer != null) {
        window.clearTimeout(retryDelayTimer);
        retryDelayTimer = null;
      }
      for (const probe of probes) probe.abort();
      setState((current) => reduceConnectivity(current, { type: "browser-offline" }));
    };
    const onOnline = () => {
      const phase = stateRef.current.phase;
      setState((current) => reduceConnectivity(current, { type: "browser-online" }));
      if (phase === "online" || phase === "restored") return;
      verify(false);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      generation.current += 1;
      if (retryDelayTimer != null) window.clearTimeout(retryDelayTimer);
      for (const probe of probes) probe.abort();
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  const retry = () => {
    const token = ++generation.current;
    setState((current) => reduceConnectivity(current, { type: "retry" }));
    const probe = new AbortController();
    const timeout = window.setTimeout(() => probe.abort(), HEALTH_TIMEOUT_MS);
    void checkApplicationHealth(probe.signal).then((result) => {
      window.clearTimeout(timeout);
      if (token !== generation.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setState((current) => reduceConnectivity(current, { type: "browser-offline" }));
        return;
      }
      setState((current) =>
        reduceConnectivity(current, result === "ok" ? { type: "health-ok" } : { type: "health-failed" }),
      );
    });
  };

  const modalOpen = connectivityModalOpen(state.phase);
  const copy = copyFor(state);
  const offlineVisual = state.phase === "offline" || (state.phase === "verifying" && state.reason !== "health");

  return (
    <>
      {state.phase === "degraded" ? (
        <div
          className="fixed inset-x-0 top-0 z-[70] flex flex-wrap items-center justify-between gap-2 border-b border-[var(--issm-line)] bg-white px-3 py-2 text-sm shadow-sm"
          role="status"
          data-issm-connectivity="degraded"
        >
          <span className="text-[var(--issm-ink)]">ISSM is still unreachable. This page and your entries are unchanged.</span>
          <button type="button" className="rounded-md bg-[var(--issm-navy)] px-3 py-1.5 text-xs font-bold text-white" onClick={retry}>
            Retry
          </button>
        </div>
      ) : null}
      {modalOpen ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(24,38,91,0.45)] p-3 sm:items-center" data-issm-connectivity={state.phase}>
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            tabIndex={-1}
            className="max-h-[calc(100vh-1.5rem)] w-full max-w-md overflow-auto rounded-2xl border border-[var(--issm-line)] bg-white p-5 text-[var(--issm-ink)] shadow-xl outline-none sm:p-6"
          >
            <Image
              src="/issm-logo.png"
              alt="ISSM"
              width={160}
              height={40}
              unoptimized
              style={{ height: 40, width: "auto" }}
            />
            <div className="mt-4 flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-full bg-[var(--issm-brand-soft)] text-[var(--issm-brand)]">
                {state.phase === "restored" ? (
                  <Wifi aria-hidden className="size-5" />
                ) : state.phase === "unreachable" || state.reason === "health" ? (
                  <CloudOff aria-hidden className="size-5" />
                ) : (
                  <WifiOff aria-hidden className="size-5" />
                )}
              </span>
              <div>
                <p className="m-0 text-xs font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  {offlineVisual ? "No internet connection" : state.phase === "restored" ? "Back online" : "Server unreachable"}
                </p>
                <h2 id={titleId} className="m-0 text-xl font-bold">
                  {copy.title}
                </h2>
              </div>
            </div>
            <p id={descriptionId} className="m-0 mt-3 text-sm leading-6 text-[var(--issm-muted)]">
              {copy.message}
            </p>
            {state.phase === "offline" || state.phase === "verifying" ? (
              <p className="m-0 mt-3 flex items-center gap-2 text-sm font-semibold text-[var(--issm-brand-dark)]">
                <IssmSpinner className="text-current" />
                <span>{state.phase === "verifying" ? "Checking ISSM…" : "Reconnecting automatically"}</span>
              </p>
            ) : null}
            <div className="mt-4">
              <UploadProgressDock variant="inline" />
            </div>
            {state.phase === "unreachable" || (state.phase === "verifying" && state.reason === "health") ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="rounded-md bg-[var(--issm-brand)] px-3 py-2 text-sm font-bold text-white" onClick={retry}>
                  Retry
                </button>
                {state.phase === "unreachable" ? (
                  <button
                    type="button"
                    className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm font-semibold"
                    onClick={() => setState((current) => reduceConnectivity(current, { type: "dismiss-unreachable" }))}
                  >
                    Stay on this page
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <UploadProgressDock />
      )}
    </>
  );
}
