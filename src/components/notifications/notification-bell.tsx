"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { notificationsHrefFromRoleLabel } from "@/lib/notifications/cta";

export const ACADEMICS_NOTIFICATIONS_UPDATED_EVENT = "issm:notifications-updated";

const BELL_COUNT_CACHE_TTL_MS = 30_000;
const bellCountCache = new Map<string, { at: number; count: number; disabled: boolean }>();
const bellInflight = new Map<string, Promise<{ count: number; disabled: boolean }>>();

function fetchBellCountDeduped(href: string): Promise<{ count: number; disabled: boolean }> {
  const existing = bellInflight.get(href);
  if (existing) return existing;
  const task = fetch("/api/academics/notifications/unread-count", {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
  })
    .then(async (res) => {
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        const result = { count: 0, disabled: true };
        bellCountCache.set(href, { at: Date.now(), ...result });
        return result;
      }
      if (!res.ok) {
        const prev = bellCountCache.get(href);
        const result = { count: prev?.count ?? 0, disabled: false };
        bellCountCache.set(href, { at: Date.now(), ...result });
        return result;
      }
      const data = (await res.json()) as { unreadCount?: number; enabled?: boolean };
      if (data.enabled === false) {
        const result = { count: 0, disabled: true };
        bellCountCache.set(href, { at: Date.now(), ...result });
        return result;
      }
      const next = typeof data.unreadCount === "number" ? data.unreadCount : 0;
      const result = { count: next, disabled: false };
      bellCountCache.set(href, { at: Date.now(), ...result });
      return result;
    })
    .catch(() => {
      const prev = bellCountCache.get(href);
      const result = { count: prev?.count ?? 0, disabled: false };
      bellCountCache.set(href, { at: Date.now(), ...result });
      return result;
    })
    .finally(() => {
      bellInflight.delete(href);
    });
  bellInflight.set(href, task);
  return task;
}

export function notifyAcademicsBellChanged() {
  bellCountCache.clear();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ACADEMICS_NOTIFICATIONS_UPDATED_EVENT));
  }
}

/**
 * Client bell — count loads after paint with a 30s route-transition TTL,
 * in-flight deduplication, failure cooldown, and immediate refresh on read.
 */
export function NotificationBell({
  roleLabel,
  iconOnly = false,
}: {
  roleLabel: string;
  iconOnly?: boolean;
}) {
  const href = notificationsHrefFromRoleLabel(roleLabel);
  const [count, setCount] = useState(() => {
    if (!href) return 0;
    const hit = bellCountCache.get(href);
    return hit && Date.now() - hit.at <= BELL_COUNT_CACHE_TTL_MS ? hit.count : 0;
  });

  const refreshCount = useCallback(
    (force = false) => {
      if (!href) return () => undefined;
      if (!force) {
        const hit = bellCountCache.get(href);
        if (hit && Date.now() - hit.at <= BELL_COUNT_CACHE_TTL_MS) {
          return () => undefined;
        }
      }
      let cancelled = false;
      const timer = window.setTimeout(() => {
        void fetchBellCountDeduped(href).then((result) => {
          if (!cancelled) {
            setCount(result.disabled ? 0 : result.count);
          }
        });
      }, 0);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    },
    [href],
  );

  useEffect(() => {
    const cancelInitial = refreshCount(false);
    let cancelEvent: (() => void) | undefined;
    const handleUpdated = () => {
      cancelEvent?.();
      cancelEvent = refreshCount(true);
    };
    window.addEventListener(ACADEMICS_NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
    return () => {
      cancelInitial();
      cancelEvent?.();
      window.removeEventListener(ACADEMICS_NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
    };
  }, [refreshCount]);

  if (!href) return null;

  if (iconOnly) {
    return (
      <Link
        href={href}
        aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--issm-navy)] hover:bg-[var(--issm-brand-soft)]"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {count > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-[var(--issm-brand)] px-1 text-center text-[10px] font-bold text-white">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </Link>
    );
  }

  return (
    <Link href={href} className="relative text-sm text-muted-foreground hover:text-foreground">
      Notifications
      {count > 0 ? (
        <span className="ml-1 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">
          {count}
        </span>
      ) : null}
    </Link>
  );
}
