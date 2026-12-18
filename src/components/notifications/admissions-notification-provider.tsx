"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { RealtimeClient, type RealtimeChannel } from "@supabase/realtime-js";
import { NOTIFICATIONS_LOGOUT_EVENT } from "@/lib/notifications/client-device";
import { ACADEMICS_NOTIFICATIONS_UPDATED_EVENT } from "@/components/notifications/notification-bell";
import {
  clearRealtimeTokenClientCache,
  fetchRealtimeTokenConfig,
  type RealtimeTokenConfig,
} from "@/lib/notifications/realtime-token-client";
import { playNotificationArrivalBeeps } from "@/lib/notifications/arrival-beep";
import { ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS } from "@/lib/notifications/arrival-toast-autodismiss";
import { NotificationArrivalToasts } from "@/components/notifications/notification-arrival-toast";
import type { NotificationItemV1 } from "@/types/notifications";

export type NotificationRealtimeStatus = "disabled" | "connecting" | "connected" | "fallback";

type NotificationContextValue = {
  enabled: boolean;
  webPushEnabled: boolean;
  vapidPublicKey: string | null;
  items: NotificationItemV1[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  realtimeStatus: NotificationRealtimeStatus;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
};

const AdmissionsNotificationContext = createContext<NotificationContextValue | null>(null);

export function useAdmissionsNotifications() {
  return useContext(AdmissionsNotificationContext);
}

const FALLBACK_COOLDOWN_MS = 30_000;
const MIN_BACKGROUND_REFRESH_GAP_MS = 5_000;
const FAILURE_BACKOFF_STEPS_MS = [10_000, 30_000, 60_000] as const;

export function AdmissionsNotificationProvider({
  enabled,
  webPushEnabled,
  vapidPublicKey,
  userId,
  institutionId,
  children,
}: {
  enabled: boolean;
  webPushEnabled: boolean;
  vapidPublicKey: string | null;
  userId: string;
  institutionId: string;
  children: ReactNode;
}) {
  const [items, setItems] = useState<NotificationItemV1[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<NotificationRealtimeStatus>(
    enabled ? "connecting" : "disabled",
  );
  const [arrivals, setArrivals] = useState<NotificationItemV1[]>([]);

  const activeOwnerRef = useRef(`${institutionId}:${userId}`);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const inboxReadyRef = useRef(false);
  const hasItemsRef = useRef(false);
  const lastFetchAtRef = useRef(0);
  const failureCountRef = useRef(0);
  const nextRetryAfterRef = useRef(0);
  const inflightRefreshRef = useRef<Promise<boolean> | null>(null);

  const resetLocalState = useCallback(() => {
    setItems([]);
    setUnreadCount(0);
    setError(null);
    setLoading(false);
    setArrivals([]);
    knownIdsRef.current = new Set();
    inboxReadyRef.current = false;
    hasItemsRef.current = false;
    failureCountRef.current = 0;
    nextRetryAfterRef.current = 0;
  }, []);

  const dismissArrival = useCallback((id: string) => {
    setArrivals((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshInbox = useCallback(
    async (options?: { force?: boolean }): Promise<boolean> => {
      if (!enabled || !userId || !institutionId) return false;
      const force = Boolean(options?.force);
      const now = Date.now();
      if (!force && nextRetryAfterRef.current > now) {
        return false;
      }
      if (!force && lastFetchAtRef.current > 0 && now - lastFetchAtRef.current < MIN_BACKGROUND_REFRESH_GAP_MS) {
        return true;
      }
      if (inflightRefreshRef.current) {
        return inflightRefreshRef.current;
      }
      const ownerSnapshot = `${institutionId}:${userId}`;
      if (!hasItemsRef.current) {
        setLoading(true);
      }
      setError(null);

      const task = (async (): Promise<boolean> => {
        try {
          const response = await fetch("/api/notifications?limit=15&page=1&skipTotal=1", {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
          });
          if (activeOwnerRef.current !== ownerSnapshot) return false;
          if (response.status === 401 || response.status === 403) {
            resetLocalState();
            setRealtimeStatus("disabled");
            return false;
          }
          if (!response.ok) {
            const step = Math.min(failureCountRef.current, FAILURE_BACKOFF_STEPS_MS.length - 1);
            failureCountRef.current += 1;
            nextRetryAfterRef.current = Date.now() + FAILURE_BACKOFF_STEPS_MS[step]!;
            setError("Could not load notifications.");
            return false;
          }
          const data = (await response.json()) as {
            ok?: boolean;
            enabled?: boolean;
            items?: NotificationItemV1[];
            unreadCount?: number;
          };
          if (activeOwnerRef.current !== ownerSnapshot) return false;
          if (data.enabled === false) {
            resetLocalState();
            setRealtimeStatus("disabled");
            return false;
          }
          const nextItems = Array.isArray(data.items) ? data.items : [];
          failureCountRef.current = 0;
          nextRetryAfterRef.current = 0;
          hasItemsRef.current = nextItems.length > 0;
          setItems(nextItems);
          setUnreadCount(typeof data.unreadCount === "number" ? data.unreadCount : 0);
          lastFetchAtRef.current = Date.now();
          if (!inboxReadyRef.current) {
            knownIdsRef.current = new Set(nextItems.map((item) => item.id));
            inboxReadyRef.current = true;
          } else {
            const known = knownIdsRef.current;
            const fresh = nextItems.filter((item) => !known.has(item.id) && !item.readAt);
            knownIdsRef.current = new Set(nextItems.map((item) => item.id));
            if (fresh.length > 0) {
              setArrivals((prev) => {
                const seen = new Set(prev.map((item) => item.id));
                const added = fresh.filter((item) => !seen.has(item.id));
                return [...added, ...prev].slice(0, 4);
              });
              for (let index = 0; index < fresh.length; index += 1) {
                playNotificationArrivalBeeps();
              }
            }
          }
          return true;
        } catch {
          if (activeOwnerRef.current === ownerSnapshot) {
            const step = Math.min(failureCountRef.current, FAILURE_BACKOFF_STEPS_MS.length - 1);
            failureCountRef.current += 1;
            nextRetryAfterRef.current = Date.now() + FAILURE_BACKOFF_STEPS_MS[step]!;
            setError("Network error while loading notifications.");
          }
          return false;
        } finally {
          inflightRefreshRef.current = null;
          setLoading(false);
        }
      })();

      inflightRefreshRef.current = task;
      return task;
    },
    [enabled, institutionId, userId, resetLocalState],
  );

  const refresh = useCallback(async () => {
    await refreshInbox({ force: true });
  }, [refreshInbox]);

  const refreshInboxRef = useRef(refreshInbox);
  const resetLocalStateRef = useRef(resetLocalState);
  useEffect(() => {
    refreshInboxRef.current = refreshInbox;
    resetLocalStateRef.current = resetLocalState;
  }, [refreshInbox, resetLocalState]);

  const markRead = useCallback(
    async (id: string) => {
      if (!enabled) return;
      const target = items.find((item) => item.id === id);
      const wasUnread = Boolean(target && !target.readAt);
      const nowIso = new Date().toISOString();

      if (wasUnread) {
        setItems((prev) =>
          prev.map((item) => (item.id === id ? { ...item, readAt: nowIso } : item)),
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }

      try {
        const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
          method: "POST",
          credentials: "same-origin",
        });
        if (!res.ok && wasUnread) {
          void refresh();
        }
      } catch {
        if (wasUnread) void refresh();
      }
    },
    [enabled, items, refresh],
  );

  const markAllRead = useCallback(async () => {
    if (!enabled) return;
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })));
    setUnreadCount(0);
    try {
      const res = await fetch("/api/notifications/read-all", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) void refresh();
    } catch {
      void refresh();
    }
  }, [enabled, refresh]);

  // Reset state immediately if authenticated user or institution changes.
  useEffect(() => {
    const nextOwner = `${institutionId}:${userId}`;
    if (activeOwnerRef.current !== nextOwner) {
      activeOwnerRef.current = nextOwner;
      clearRealtimeTokenClientCache();
      resetLocalState();
    }
  }, [institutionId, userId, resetLocalState]);

  // Initial load + single private Realtime Broadcast subscription per user session.
  useEffect(() => {
    if (!enabled || !userId || !institutionId) {
      return;
    }

    let cancelled = false;
    let client: RealtimeClient | null = null;
    let channel: RealtimeChannel | null = null;

    const cleanupConnection = () => {
      if (channel && client) {
        void client.removeChannel(channel).catch(() => {});
      }
      if (client) {
        client.disconnect();
      }
      channel = null;
      client = null;
    };

    const fetchTokenConfig = async (): Promise<RealtimeTokenConfig | null> => {
      const json = await fetchRealtimeTokenConfig({ userId, institutionId });
      if (!json) return null;
      if (json.userId !== userId || json.institutionId !== institutionId) {
        clearRealtimeTokenClientCache();
        resetLocalStateRef.current();
        return null;
      }
      return json;
    };

    // Defer inbox + realtime so primary navigation is not contested on cold load.
    // Check inbox eligibility first so non-pilot users never trigger 404 realtime-token calls.
    const initTimer = window.setTimeout(() => {
      if (cancelled) return;
      void refreshInboxRef.current({ force: true }).then((isActive) => {
        if (cancelled || !isActive) return;

        void fetchTokenConfig().then((cfg) => {
          if (cancelled) return;
          if (!cfg || !cfg.realtimeUrl || !cfg.apikey || !cfg.topic || !cfg.accessToken) {
            setRealtimeStatus("fallback");
            return;
          }

          client = new RealtimeClient(cfg.realtimeUrl, {
            params: { apikey: cfg.apikey },
            accessToken: async () => {
              const next = await fetchTokenConfig();
              return next?.accessToken ?? null;
            },
          });
          client.setAuth(cfg.accessToken);
          client.connect();

          channel = client.channel(cfg.topic, { config: { private: true } });
          channel
            .on("broadcast", { event: "notification.created" }, () => {
              if (!cancelled) void refreshInboxRef.current();
            })
            .on("broadcast", { event: "notification.read" }, () => {
              if (!cancelled) void refreshInboxRef.current();
            })
            .subscribe((status) => {
              if (cancelled) return;
              if (status === "SUBSCRIBED") {
                setRealtimeStatus("connected");
              } else if (
                status === "CHANNEL_ERROR" ||
                status === "TIMED_OUT" ||
                status === "CLOSED"
              ) {
                setRealtimeStatus("fallback");
              }
            });
        });
      });
    }, 1_500);

    const onVisibility = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (Date.now() - lastFetchAtRef.current >= FALLBACK_COOLDOWN_MS) {
        void refreshInboxRef.current();
      }
    };

    const onLogoutCleanup = () => {
      clearRealtimeTokenClientCache();
      resetLocalStateRef.current();
      setRealtimeStatus("disabled");
      cleanupConnection();
    };

    const onNotificationsUpdated = () => {
      if (cancelled) return;
      void refreshInboxRef.current({ force: true });
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(NOTIFICATIONS_LOGOUT_EVENT, onLogoutCleanup);
    window.addEventListener(ACADEMICS_NOTIFICATIONS_UPDATED_EVENT, onNotificationsUpdated);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(NOTIFICATIONS_LOGOUT_EVENT, onLogoutCleanup);
      window.removeEventListener(ACADEMICS_NOTIFICATIONS_UPDATED_EVENT, onNotificationsUpdated);
      cleanupConnection();
    };
  }, [enabled, institutionId, userId]);

  // Bounded visibility-gated fallback poll only when Realtime Broadcast is unavailable.
  useEffect(() => {
    if (!enabled || !userId || !institutionId || realtimeStatus !== "fallback") {
      return;
    }
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshInboxRef.current();
      }
    }, 45_000);
    return () => window.clearInterval(intervalId);
  }, [enabled, institutionId, userId, realtimeStatus]);

  const effectiveRealtimeStatus: NotificationRealtimeStatus =
    !enabled || !userId || !institutionId ? "disabled" : realtimeStatus;

  const value = useMemo<NotificationContextValue>(
    () => ({
      enabled,
      webPushEnabled,
      vapidPublicKey,
      items,
      unreadCount,
      loading,
      error,
      realtimeStatus: effectiveRealtimeStatus,
      refresh,
      markRead,
      markAllRead,
    }),
    [
      enabled,
      webPushEnabled,
      vapidPublicKey,
      items,
      unreadCount,
      loading,
      error,
      effectiveRealtimeStatus,
      refresh,
      markRead,
      markAllRead,
    ],
  );

  return (
    <AdmissionsNotificationContext.Provider value={value}>
      {children}
      <NotificationArrivalToasts
        items={arrivals}
        onClose={dismissArrival}
        autoDismissMs={ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS}
      />
    </AdmissionsNotificationContext.Provider>
  );
}
