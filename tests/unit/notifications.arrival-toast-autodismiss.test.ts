/** @vitest-environment jsdom */
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
  clearArrivalDismissTimers,
  syncArrivalDismissTimers,
  type ArrivalDismissTimerMap,
} from "@/lib/notifications/arrival-toast-autodismiss";
import { NotificationArrivalToasts } from "@/components/notifications/notification-arrival-toast";
import type { NotificationItemV1 } from "@/types/notifications";

function item(id: string, title = id): NotificationItemV1 {
  return {
    id,
    title,
    bodyText: `${title} body`,
    ctaPath: "/admissions/leads/x",
    importance: "NORMAL",
    readAt: null,
    createdAt: new Date().toISOString(),
    eventType: "LEAD_CREATED",
    category: "ADMISSIONS_LEADS",
    priority: "NORMAL",
    targetType: "LEAD",
    targetId: "lead-1",
  };
}

describe("Admissions arrival toast auto-dismiss (timing)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses exactly 2000ms for temporary Admissions arrival popups", () => {
    expect(ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS).toBe(2000);
  });

  it("dismisses each notification independently without resetting earlier timers", () => {
    const timers: ArrivalDismissTimerMap = new Map();
    const dismissed: string[] = [];
    const onDismiss = (id: string) => dismissed.push(id);

    syncArrivalDismissTimers({
      itemIds: ["a"],
      timers,
      dismissMs: ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
      onDismiss,
    });
    expect(timers.size).toBe(1);

    vi.advanceTimersByTime(1000);
    syncArrivalDismissTimers({
      itemIds: ["a", "b"],
      timers,
      dismissMs: ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
      onDismiss,
    });
    expect(timers.size).toBe(2);
    expect(dismissed).toEqual([]);

    vi.advanceTimersByTime(1000);
    expect(dismissed).toEqual(["a"]);
    expect(timers.has("a")).toBe(false);
    expect(timers.has("b")).toBe(true);

    vi.advanceTimersByTime(1000);
    expect(dismissed).toEqual(["a", "b"]);
    expect(timers.size).toBe(0);
  });

  it("clears timers on manual dismiss and does not fire stale callbacks", () => {
    const timers: ArrivalDismissTimerMap = new Map();
    const dismissed: string[] = [];
    syncArrivalDismissTimers({
      itemIds: ["a"],
      timers,
      dismissMs: ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
      onDismiss: (id) => dismissed.push(id),
    });

    syncArrivalDismissTimers({
      itemIds: [],
      timers,
      dismissMs: ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
      onDismiss: (id) => dismissed.push(id),
    });
    expect(timers.size).toBe(0);

    vi.advanceTimersByTime(5000);
    expect(dismissed).toEqual([]);
  });

  it("clears all timers on unmount helper", () => {
    const timers: ArrivalDismissTimerMap = new Map();
    syncArrivalDismissTimers({
      itemIds: ["a", "b"],
      timers,
      dismissMs: ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS,
      onDismiss: () => undefined,
    });
    clearArrivalDismissTimers(timers);
    expect(timers.size).toBe(0);
    vi.advanceTimersByTime(5000);
  });
});

describe("NotificationArrivalToasts rendered timing", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.useRealTimers();
  });

  it("appears immediately, auto-dismisses at 2000ms, keeps independent timers, and supports manual X", async () => {
    const closed: string[] = [];
    function Harness({ initial }: { initial: NotificationItemV1[] }) {
      const [items, setItems] = useState(initial);
      useEffect(() => {
        const t = setTimeout(() => {
          setItems((prev) => [...prev, item("n2", "Second")]);
        }, 800);
        return () => clearTimeout(t);
      }, []);
      return createElement(NotificationArrivalToasts, {
        items,
        onClose: (id: string) => {
          closed.push(id);
          setItems((prev) => prev.filter((row) => row.id !== id));
        },
      });
    }

    await act(async () => {
      root.render(createElement(Harness, { initial: [item("n1", "First")] }));
    });

    expect(host.querySelector('[data-testid="notification-arrival-toast-n1"]')).toBeTruthy();
    expect(
      host
        .querySelector("[data-testid='notification-arrival-toasts']")
        ?.getAttribute("data-autodismiss-ms"),
    ).toBe("2000");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(host.querySelector('[data-testid="notification-arrival-toast-n2"]')).toBeTruthy();

    // First toast: 2000ms from appearance (800 already elapsed + 1200).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(closed).toEqual(["n1"]);
    expect(host.querySelector('[data-testid="notification-arrival-toast-n1"]')).toBeNull();
    expect(host.querySelector('[data-testid="notification-arrival-toast-n2"]')).toBeTruthy();

    // Second toast still had 800ms remaining after the first dismissed.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(closed).toEqual(["n1", "n2"]);
    expect(host.querySelector('[data-testid="notification-arrival-toasts"]')).toBeNull();

    // Manual X still works immediately.
    closed.length = 0;
    await act(async () => {
      root.render(
        createElement(NotificationArrivalToasts, {
          items: [item("n3", "Manual")],
          onClose: (id: string) => closed.push(id),
        }),
      );
    });
    const button = host.querySelector(
      '[data-testid="notification-arrival-toast-n3"] button[aria-label="Close notification"]',
    ) as HTMLButtonElement | null;
    expect(button).toBeTruthy();
    await act(async () => {
      button!.click();
    });
    expect(closed).toEqual(["n3"]);
  });
});
