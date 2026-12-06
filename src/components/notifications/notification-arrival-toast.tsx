"use client";

import { X } from "lucide-react";
import type { NotificationItemV1 } from "@/types/notifications";

export function NotificationArrivalToasts({
  items,
  onClose,
}: {
  items: NotificationItemV1[];
  onClose: (id: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-[5.25rem] z-[80] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
      data-testid="notification-arrival-toasts"
    >
      {items.map((item) => (
        <section
          key={item.id}
          role="dialog"
          aria-modal="false"
          aria-label={item.title || "Notification"}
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
