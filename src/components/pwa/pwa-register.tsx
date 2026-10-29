"use client";

import { useEffect, useRef, useState } from "react";
import {
  PWA_SKIP_WAITING_MESSAGE,
  shouldReloadForControllerChange,
  shouldShowUpdateReady,
} from "@/components/pwa/update-flow";

export function PwaRegister() {
  const [hasController, setHasController] = useState(false);
  const [hasWaitingWorker, setHasWaitingWorker] = useState(false);
  const [userRequestedUpdate, setUserRequestedUpdate] = useState(false);
  const userRequestedRef = useRef(false);
  const waitingRef = useRef<ServiceWorker | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    let registration: ServiceWorkerRegistration | undefined;
    let cancelled = false;
    let reloaded = false;

    const reloadIfRequested = () => {
      if (!shouldReloadForControllerChange(userRequestedRef.current)) return;
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };

    const onControllerChange = () => {
      reloadIfRequested();
    };

    const watchInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const onState = () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          waitingRef.current = registration?.waiting ?? worker;
          setHasController(true);
          setHasWaitingWorker(true);
        }
        if (worker.state === "activated") {
          reloadIfRequested();
        }
      };
      worker.addEventListener("statechange", onState);
    };

    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      registration?.update().catch(() => {
        // An update check must not affect auth or routing.
      });
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibility);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((nextRegistration) => {
        if (cancelled) return;
        registration = nextRegistration;
        setHasController(Boolean(navigator.serviceWorker.controller));
        if (nextRegistration.waiting && navigator.serviceWorker.controller) {
          waitingRef.current = nextRegistration.waiting;
          setHasController(true);
          setHasWaitingWorker(true);
        }
        watchInstalling(nextRegistration.installing);
        nextRegistration.addEventListener("updatefound", () => {
          watchInstalling(nextRegistration.installing);
        });
      })
      .catch(() => {
        // Registration failure must not change authentication, redirects, or role routing.
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  function onUpdateReady() {
    const waiting = waitingRef.current;
    if (!waiting) return;
    userRequestedRef.current = true;
    setUserRequestedUpdate(true);
    waiting.postMessage(PWA_SKIP_WAITING_MESSAGE);
  }

  if (
    !shouldShowUpdateReady({
      hasController,
      hasWaitingWorker,
      userRequestedUpdate,
    })
  ) {
    return null;
  }

  return (
    <div style={{ position: "fixed", right: 16, bottom: 16, zIndex: 80 }}>
      <button
        type="button"
        onClick={onUpdateReady}
        style={{
          background: "#283068",
          color: "#ffffff",
          border: 0,
          borderRadius: 10,
          minHeight: 44,
          padding: "10px 16px",
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        Update ready
      </button>
    </div>
  );
}
