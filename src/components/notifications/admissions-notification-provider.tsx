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

type RealtimeTokenPayload = {
  ok?: boolean;
  realtimeUrl?: string;
  apikey?: string;
  topic?: string;
  accessToken?: string;
  userId?: string;
  institutionId?: string;
};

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
  const lastFetchAtRef = useRef(0);
  const fetchingRef = useRef(false);

  const resetLocalState = useCallback(() => {
    setItems([]);
    setUnreadCount(0);
    setError(null);
    setLoading(false);
    setArrivals([]);
    knownIdsRef.current = new Set();
    inboxReadyRef.current = false;
  }, []);

  const dismissArrival = useCallback((id: string) => {
    setArrivals((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshInbox = useCallback(async (): Promise<boolean> => {
    if (!enabled || !userId || !institutionId) return false;
    if (fetchingRef.current) return true;
    fetchingRef.current = true;
    const ownerSnapshot = `${institutionId}:${userId}`;
    setLoading((prev) => (items.length === 0 ? true : prev));
    setError(null);
    try {
      const response = await fetch("/api/notifications?limit=15&page=1", {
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
        setError("Network error while loading notifications.");
      }
      return false;
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  }, [enabled, institutionId, userId, items.length, resetLocalState]);

  const refresh = useCallback(async () => {
    await refreshInbox();
  }, [refreshInbox]);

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

    // Once FEATURE_DISABLED / non-pilot 404 is seen, stop further realtime-token calls
    // for this mount (accessToken refresh must not re-hit a known-disabled endpoint).
    let realtimeUnavailable = false;

    const fetchTokenConfig = async (): Promise<RealtimeTokenPayload | null> => {
      if (realtimeUnavailable) return null;
      try {
        const res = await fetch("/api/notifications/realtime-token", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });
        if (res.status === 404 || res.status === 403) {
          realtimeUnavailable = true;
          return null;
        }
        if (!res.ok) return null;
        const json = (await res.json()) as RealtimeTokenPayload;
        if (!json.ok || !json.realtimeUrl || !json.apikey || !json.topic || !json.accessToken) {
          return null;
        }
        if (json.userId !== userId || json.institutionId !== institutionId) {
          resetLocalState();
          return null;
        }
        return json;
      } catch {
        return null;
      }
    };

    // Defer inbox + realtime so primary navigation is not contested on cold load.
    // Check inbox eligibility first so non-pilot users never trigger 404 realtime-token calls.
    const initTimer = window.setTimeout(() => {
      if (cancelled) return;
      void refreshInbox().then((isActive) => {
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
              if (!cancelled) void refresh();
            })
            .on("broadcast", { event: "notification.read" }, () => {
              if (!cancelled) void refresh();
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
        void refresh();
      }
    };

    const onLogoutCleanup = () => {
      resetLocalState();
      setRealtimeStatus("disabled");
      cleanupConnection();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(NOTIFICATIONS_LOGOUT_EVENT, onLogoutCleanup);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(NOTIFICATIONS_LOGOUT_EVENT, onLogoutCleanup);
      cleanupConnection();
    };
  }, [enabled, institutionId, userId, refresh, refreshInbox, resetLocalState]);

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
