"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Bell, CheckCheck, RefreshCw, Settings, Volume2, VolumeX } from "lucide-react";
import { useAdmissionsNotifications } from "@/components/notifications/admissions-notification-provider";
import {
  NOTIFICATION_SOUND_MUTE_EVENT,
  NOTIFICATION_SOUND_MUTE_STORAGE_KEY,
  isNotificationSoundMuted,
  toggleNotificationSoundMuted,
} from "@/lib/notifications/arrival-beep";
import { formatNotificationTimeIst } from "@/lib/notifications/v1-config";
import type { NotificationPriorityV1 } from "@/types/notifications";
import { IssmLoader } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

function priorityBadgeClass(priority: NotificationPriorityV1): string {
  switch (priority) {
    case "URGENT":
      return "bg-[var(--issm-danger-soft)] text-[var(--issm-danger)] border-[var(--issm-danger)]/30";
    case "HIGH":
      return "bg-[var(--issm-warning-soft)] text-[var(--issm-amber)] border-[var(--issm-amber-border)]/40";
    default:
      return "bg-[var(--issm-bg)] text-[var(--issm-muted)] border-[var(--issm-line)]";
  }
}

const DESKTOP_BREAKPOINT = 640;
const PANEL_WIDTH = 380;
const VIEWPORT_MARGIN = 12;

type PanelPosition = {
  top: number;
  right: number;
  left?: number;
  width?: number;
};

function computePanelPosition(button: HTMLButtonElement | null): PanelPosition {
  if (typeof window === "undefined" || !button) {
    return { top: 56, right: VIEWPORT_MARGIN, left: VIEWPORT_MARGIN };
  }
  const rect = button.getBoundingClientRect();
  const vw = window.innerWidth;
  const top = Math.max(56, Math.round(rect.bottom + 8));

  if (vw < DESKTOP_BREAKPOINT) {
    return { top, left: VIEWPORT_MARGIN, right: VIEWPORT_MARGIN };
  }

  const width = Math.min(PANEL_WIDTH, vw - VIEWPORT_MARGIN * 2);
  const idealRight = Math.round(vw - rect.right);
  const maxRight = Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN);
  const right = Math.min(Math.max(VIEWPORT_MARGIN, idealRight), maxRight);
  return { top, right, width };
}

export function AdmissionsNotificationBell({
  inboxHref = "/admissions/notifications",
  settingsHref = "/admissions/settings/notifications",
  emptyDescription = "New leads, follow-ups, interviews, and alerts will appear here.",
  openMode = "admissions-open-api",
}: {
  inboxHref?: string;
  settingsHref?: string | null;
  emptyDescription?: string;
  openMode?: "admissions-open-api" | "direct";
} = {}) {
  const ctx = useAdmissionsNotifications();
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<PanelPosition>({
    top: 56,
    right: VIEWPORT_MARGIN,
    left: VIEWPORT_MARGIN,
  });
  const [soundMuted, setSoundMuted] = useState(() =>
    typeof window === "undefined" ? false : isNotificationSoundMuted(),
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const bellButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    function onMuteChange(event: Event) {
      const detail = (event as CustomEvent<{ muted?: boolean }>).detail;
      if (typeof detail?.muted === "boolean") {
        setSoundMuted(detail.muted);
        return;
      }
      setSoundMuted(isNotificationSoundMuted());
    }
    function onStorage(event: StorageEvent) {
      if (event.key && event.key !== NOTIFICATION_SOUND_MUTE_STORAGE_KEY) return;
      setSoundMuted(isNotificationSoundMuted());
    }
    window.addEventListener(NOTIFICATION_SOUND_MUTE_EVENT, onMuteChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(NOTIFICATION_SOUND_MUTE_EVENT, onMuteChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (
        target &&
        !containerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    }
    function onReposition() {
      setPanelPos(computePanelPosition(bellButtonRef.current));
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, { passive: true, capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open]);

  if (!ctx || !ctx.enabled) return null;

  const { items, unreadCount, loading, error, refresh, markRead, markAllRead } = ctx;

  function onToggleMute() {
    const muted = toggleNotificationSoundMuted();
    setSoundMuted(muted);
  }

  return (
    <div ref={containerRef} className="relative flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onToggleMute}
        className={cn(
          "issm-adm-focus-ring inline-flex h-9 w-9 items-center justify-center rounded-[var(--issm-radius-control)] border bg-[var(--issm-surface)] hover:border-[var(--issm-brand)]",
          soundMuted
            ? "border-[var(--issm-danger)]/40 text-[var(--issm-danger)]"
            : "border-[var(--issm-line)] text-[var(--issm-navy)]",
        )}
        aria-label={soundMuted ? "Unmute notification sound" : "Mute notification sound"}
        aria-pressed={soundMuted}
        title={soundMuted ? "Sound off — click to unmute" : "Mute notification sound"}
        data-testid="notification-sound-mute-nav"
      >
        {soundMuted ? (
          <VolumeX className="h-4 w-4" aria-hidden />
        ) : (
          <Volume2 className="h-4 w-4" aria-hidden />
        )}
      </button>
      <button
        ref={bellButtonRef}
        type="button"
        className="issm-adm-focus-ring relative inline-flex h-9 w-9 items-center justify-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] text-[var(--issm-navy)] hover:border-[var(--issm-brand)]"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={panelId}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        onClick={() => {
          const next = !open;
          if (next) {
            setPanelPos(computePanelPosition(bellButtonRef.current));
            void refresh();
          }
          setOpen(next);
        }}
        data-testid="admissions-notification-bell"
      >
        <Bell className="h-4 w-4" aria-hidden />
        {unreadCount > 0 ? (
          <span
            className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-[var(--issm-brand)] px-1 text-center text-[10px] font-bold leading-[18px] text-white"
            data-testid="admissions-notification-badge"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label="Recent notifications"
              data-testid="admissions-notification-panel"
              style={{
                top: panelPos.top,
                right: panelPos.right,
                ...(panelPos.left !== undefined ? { left: panelPos.left } : null),
                ...(panelPos.width !== undefined ? { width: panelPos.width } : null),
              }}
              className="fixed z-[100] flex max-h-[min(78vh,520px)] flex-col overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow)]"
            >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--issm-line)] px-3 py-2.5">
            <div className="flex items-center gap-2">
              <h2 className="m-0 text-[13px] font-bold text-[var(--issm-navy)]">Notifications</h2>
              {unreadCount > 0 ? (
                <span className="rounded-full bg-[var(--issm-brand-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--issm-brand-dark)]">
                  {unreadCount} unread
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="issm-adm-focus-ring inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                  Mark all
                </button>
              ) : null}
              {settingsHref ? (
                <Link
                  href={settingsHref}
                  onClick={() => setOpen(false)}
                  className="issm-adm-focus-ring inline-flex h-7 w-7 items-center justify-center rounded text-[var(--issm-muted)] hover:bg-[var(--issm-bg)] hover:text-[var(--issm-navy)]"
                  aria-label="Notification preferences"
                  title="Notification preferences"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden />
                </Link>
              ) : null}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[var(--issm-line)]">
            {loading && items.length === 0 ? (
              <IssmLoader variant="section" label="Loading notifications…" className="m-3 min-h-[8rem]" />
            ) : error && items.length === 0 ? (
              <div className="p-4 text-center">
                <p className="m-0 text-[12px] text-[var(--issm-danger)]">{error}</p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="issm-adm-focus-ring mt-2 inline-flex items-center gap-1 rounded border border-[var(--issm-line)] px-2.5 py-1 text-[11px] font-semibold text-[var(--issm-navy)] hover:border-[var(--issm-brand)]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden />
                  Retry
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center">
                <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">
                  You&apos;re all caught up
                </p>
                <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
                  {emptyDescription}
                </p>
              </div>
            ) : (
              items.slice(0, 10).map((item) => {
                const unread = !item.readAt;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "px-3 py-2.5 transition-colors",
                      unread ? "bg-[var(--issm-brand-soft)]/35" : "bg-[var(--issm-surface)]",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={
                          openMode === "direct"
                            ? (item.ctaPath ?? inboxHref)
                            : `/api/notifications/${encodeURIComponent(item.id)}/open`
                        }
                        onClick={() => {
                          setOpen(false);
                          if (unread) void markRead(item.id);
                        }}
                        className="issm-adm-focus-ring min-w-0 flex-1 rounded no-underline"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {unread ? (
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--issm-brand)]"
                              aria-label="Unread"
                            />
                          ) : null}
                          <span className="truncate text-[12px] font-semibold text-[var(--issm-ink)]">
                            {item.title}
                          </span>
                          {item.priority === "URGENT" || item.priority === "HIGH" ? (
                            <span
                              className={cn(
                                "rounded border px-1.5 py-0 text-[9px] font-bold uppercase",
                                priorityBadgeClass(item.priority),
                              )}
                            >
                              {item.priority}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--issm-muted)]">
                          {item.bodyText}
                        </p>
                        <p className="mt-1 text-[10px] text-[var(--issm-muted)]">
                          {formatNotificationTimeIst(item.createdAt)} IST
                        </p>
                      </a>
                      {unread ? (
                        <button
                          type="button"
                          onClick={() => void markRead(item.id)}
                          className="issm-adm-focus-ring shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
                        >
                          Mark read
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-[11px] font-semibold">
            <Link
              href={inboxHref}
              onClick={() => setOpen(false)}
              className="text-[var(--issm-navy)] no-underline hover:underline"
            >
              View all notifications
            </Link>
            {settingsHref ? (
              <Link
                href={settingsHref}
                onClick={() => setOpen(false)}
                className="text-[var(--issm-muted)] no-underline hover:text-[var(--issm-navy)]"
              >
                Preferences
              </Link>
            ) : null}
          </div>
        </div>,
            document.body,
          )
        : null}
    </div>
  );
}
