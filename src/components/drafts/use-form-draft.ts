"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  discardFormDraftAction,
  getFormDraftAction,
  saveFormDraftAction,
} from "@/server/actions/form-drafts";
import type { FormDraftDomain, FormDraftStatus } from "@/lib/drafts/types";

type UseFormDraftOptions = {
  domain: FormDraftDomain;
  recordKey: string;
  /** Debounce idle before autosave (ms). 0 disables idle autosave. */
  idleMs?: number;
  enabled?: boolean;
  onRestored?: (payload: Record<string, unknown>) => void;
};

/**
 * Shared draft manager:
 * - Server draft is the source of truth when ISSM_FORM_DRAFTS_ENABLED
 * - Never writes sensitive payloads to localStorage / sessionStorage
 * - Tracks Saving / Saved / Offline / Save Failed without false-success claims
 */
export function useFormDraft(options: UseFormDraftOptions) {
  const idleMs = options.idleMs ?? 1200;
  const [status, setStatus] = useState<FormDraftStatus | "IDLE">("IDLE");
  const [version, setVersion] = useState<number | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [serverEnabled, setServerEnabled] = useState(false);
  const [dirty, setDirty] = useState(false);
  const payloadRef = useRef<Record<string, unknown> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const versionRef = useRef<number | null>(null);
  const online = typeof navigator === "undefined" ? true : navigator.onLine;

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    versionRef.current = version;
  }, [version]);

  const flushSave = useCallback(async () => {
    if (!options.enabled) return;
    if (!payloadRef.current) return;
    if (savingRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("OFFLINE");
      setMessage("You are offline. Draft will save when connection returns.");
      return;
    }

    savingRef.current = true;
    setStatus("SAVING");
    setMessage(null);
    try {
      const result = await saveFormDraftAction({
        domain: options.domain,
        recordKey: options.recordKey,
        expectedVersion: versionRef.current,
        payload: payloadRef.current,
      });
      if (!result.enabled) {
        setServerEnabled(false);
        setStatus("IDLE");
        setMessage("Server draft recovery is not enabled yet.");
        return;
      }
      setServerEnabled(true);
      if (!result.ok || !result.draft) {
        setStatus("SAVE_FAILED");
        setMessage(result.ok ? "Could not save draft." : result.message);
        return;
      }
      setVersion(result.draft.version);
      setLastSavedAt(result.draft.updatedAt);
      setDirty(false);
      setStatus("SAVED");
      setMessage(null);
    } catch {
      setStatus("SAVE_FAILED");
      setMessage("Could not save draft. Try again.");
    } finally {
      savingRef.current = false;
    }
  }, [options.domain, options.enabled, options.recordKey]);

  useEffect(() => {
    function handleOnline() {
      if (dirtyRef.current) void flushSave();
    }
    function handleOffline() {
      setStatus("OFFLINE");
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flushSave]);

  useEffect(() => {
    let cancelled = false;
    if (!options.enabled) return;
    void (async () => {
      const result = await getFormDraftAction({
        domain: options.domain,
        recordKey: options.recordKey,
      });
      if (cancelled) return;
      setServerEnabled(result.enabled);
      if (result.ok && result.draft) {
        setVersion(result.draft.version);
        setLastSavedAt(result.draft.updatedAt);
        options.onRestored?.(result.draft.payload);
        setStatus("SAVED");
      }
    })();
    return () => {
      cancelled = true;
    };
    // Intentionally once per domain/recordKey mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.domain, options.recordKey, options.enabled]);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const queueSave = useCallback(
    (payload: Record<string, unknown>, opts?: { immediate?: boolean }) => {
      payloadRef.current = payload;
      setDirty(true);
      if (!options.enabled) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (opts?.immediate || idleMs <= 0) {
        void flushSave();
        return;
      }
      timerRef.current = setTimeout(() => {
        void flushSave();
      }, idleMs);
    },
    [flushSave, idleMs, options.enabled],
  );

  const saveNow = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    await flushSave();
  }, [flushSave]);

  const discard = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    payloadRef.current = null;
    setDirty(false);
    if (!serverEnabled) {
      setStatus("IDLE");
      return;
    }
    await discardFormDraftAction({
      domain: options.domain,
      recordKey: options.recordKey,
    });
    setVersion(null);
    setLastSavedAt(null);
    setStatus("IDLE");
  }, [options.domain, options.recordKey, serverEnabled]);

  return {
    status: !online && dirty ? "OFFLINE" : status,
    version,
    lastSavedAt,
    message,
    dirty,
    serverEnabled,
    queueSave,
    saveNow,
    discard,
  };
}
