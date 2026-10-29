"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { Button } from "@/components/ui/button";
import {
  cycleDialogFocus,
  initialInstallUiState,
  isDismissKey,
  isInstallDismissed,
  isStandaloneDisplay,
  readDismissedUntil,
  receiveBeforeInstallPrompt,
  reduceInstallUi,
  runInstallPrompt,
  writeDismissedUntil,
  type InstallPromptEventLike,
  type InstallUiState,
} from "@/components/pwa/install-prompt";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function readStandalone(): boolean {
  return isStandaloneDisplay({
    matchesDisplayMode: (mode) => window.matchMedia(`(display-mode: ${mode})`).matches,
    navigatorStandalone: (window.navigator as Navigator & { standalone?: boolean }).standalone === true,
  });
}

function safeStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function focusableItems(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => !element.hasAttribute("disabled"),
  );
}

export function PwaInstallDialog() {
  const [state, setState] = useState<InstallUiState>(initialInstallUiState);
  const [pending, setPending] = useState(false);
  const stateRef = useRef(state);
  const pendingRef = useRef(false);
  const promptRef = useRef<InstallPromptEventLike | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  function apply(next: InstallUiState) {
    stateRef.current = next;
    setState(next);
  }

  const dismiss = useCallback(() => {
    promptRef.current = null;
    const next = reduceInstallUi(stateRef.current, { type: "not-now" }, Date.now());
    writeDismissedUntil(safeStorage(), next.dismissedUntil);
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const until = readDismissedUntil(safeStorage());
    if (!isInstallDismissed(Date.now(), until) || until == null) return;
    apply(reduceInstallUi(stateRef.current, { type: "hydrate-dismissal", dismissedUntil: until }, Date.now()));
  }, []);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      const received = receiveBeforeInstallPrompt({
        event: event as Event & { prompt?: unknown },
        standalone: readStandalone(),
        state: stateRef.current,
        now: Date.now(),
      });
      if (received.retainEvent) {
        promptRef.current = event as unknown as InstallPromptEventLike;
      }
      if (received.next !== stateRef.current) apply(received.next);
    };

    const onInstalled = () => {
      promptRef.current = null;
      apply(reduceInstallUi(stateRef.current, { type: "appinstalled" }, Date.now()));
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!state.open) return;
    const panel = dialogRef.current;
    if (!panel) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (isDismissKey(event.key)) {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableItems(panel);
      const activeIndex = items.indexOf(document.activeElement as HTMLElement);
      const nextIndex = cycleDialogFocus({
        key: event.key,
        shiftKey: event.shiftKey,
        activeIndex,
        itemCount: items.length,
      });
      if (nextIndex == null) return;
      event.preventDefault();
      items[nextIndex]?.focus();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [state.open, dismiss]);

  function onInstall() {
    const event = promptRef.current;
    if (!event || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    void runInstallPrompt(event)
      .then((outcome) => {
        promptRef.current = null;
        const next = reduceInstallUi(stateRef.current, { type: "native-choice", outcome }, Date.now());
        if (outcome === "dismissed") writeDismissedUntil(safeStorage(), next.dismissedUntil);
        apply(next);
      })
      .catch(() => {
        promptRef.current = null;
        apply(reduceInstallUi(stateRef.current, { type: "prompt-failed" }, Date.now()));
      })
      .finally(() => {
        pendingRef.current = false;
        setPending(false);
      });
  }

  if (!state.open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-4 sm:items-center">
      <div className="absolute inset-0 bg-[var(--issm-navy)]/45" onClick={dismiss} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="issm-install-title"
        aria-describedby="issm-install-description"
        tabIndex={-1}
        className="relative z-[1] max-h-[calc(100dvh-2rem)] w-full max-w-[24rem] overflow-y-auto rounded-2xl border border-[var(--issm-line)] bg-white shadow-[0_24px_60px_rgba(40,48,104,0.22)] outline-none"
      >
        <div className="h-1.5 bg-[var(--issm-brand)]" aria-hidden />
        <div className="px-5 pb-5 pt-4">
          <div className="flex items-start justify-between gap-3">
            <IssmLogo variant="login" className="h-9 w-auto max-w-[10.5rem]" />
            <button
              type="button"
              onClick={dismiss}
              aria-label="Close"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--issm-navy)] hover:bg-[var(--issm-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)]"
            >
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>
          <h2 id="issm-install-title" className="m-0 mt-4 text-[1.35rem] font-bold leading-tight text-[var(--issm-navy)]">
            Install ISSM College OS
          </h2>
          <p className="m-0 mt-1 text-sm font-semibold text-[var(--issm-brand)]">Your campus, one tap away.</p>
          <p id="issm-install-description" className="m-0 mt-2 text-sm leading-relaxed text-[var(--issm-muted)]">
            Access attendance, academics, admissions and placements directly from your home screen.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <Button
              type="button"
              onClick={onInstall}
              disabled={pending}
              className="h-11 w-full bg-[var(--issm-brand)] text-white hover:bg-[var(--issm-brand-dark)]"
            >
              Install App
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={dismiss}
              disabled={pending}
              className="h-11 w-full border-[var(--issm-line)] text-[var(--issm-navy)]"
            >
              Not Now
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
