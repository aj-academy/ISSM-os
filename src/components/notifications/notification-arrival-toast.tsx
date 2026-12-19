"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import {
  ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
  clearArrivalDismissTimers,
  syncArrivalDismissTimers,
  type ArrivalDismissTimerMap,
} from "@/lib/notifications/arrival-toast-autodismiss";
import type { NotificationItemV1 } from "@/types/notifications";

export function NotificationArrivalToasts({
  items,
  onClose,
  autoDismissMs = ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
}: {
  items: NotificationItemV1[];
  onClose: (id: string) => void;
  /** Temporary Admissions arrival popups only. Pass 0 to disable (tests). */
  autoDismissMs?: number;
}) {
  const timersRef = useRef<ArrivalDismissTimerMap>(new Map());
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    syncArrivalDismissTimers({
      itemIds: items.map((item) => item.id),
      timers: timersRef.current,
      dismissMs: autoDismissMs,
      onDismiss: (id) => onCloseRef.current(id),
    });
  }, [items, autoDismissMs]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      clearArrivalDismissTimers(timers);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-[5.25rem] z-[80] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
      data-testid="notification-arrival-toasts"
      data-autodismiss-ms={autoDismissMs}
    >
      {items.map((item) => (
        <section
          key={item.id}
          role="dialog"
          aria-modal="false"
          aria-label={item.title || "Notification"}
          data-testid={`notification-arrival-toast-${item.id}`}
          className="pointer-events-auto border border-[var(--issm-line)] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.14)]"
        >
          <div className="flex items-start gap-2 border-l-[3px] border-l-[var(--issm-brand)] px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[13px] font-semibold leading-5 text-[var(--issm-ink)]">
                {item.title || "Notification"}
              </p>
              {item.bodyText ? (
                <p className="m-0 mt-1 line-clamp-3 text-[12px] leading-5 text-[var(--issm-muted)]">
                  {item.bodyText}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center text-[var(--issm-muted)] hover:bg-[var(--issm-bg)] hover:text-[var(--issm-ink)]"
              aria-label="Close notification"
              onClick={() => onClose(item.id)}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
