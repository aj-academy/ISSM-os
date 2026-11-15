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
import { usePathname, useRouter } from "next/navigation";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser-client";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import {
  SESSION_CLIENT_REFRESH_INTERVAL_MS,
  SESSION_WARNING_LEAD_MS,
  isIdlePolicyEnforced,
  resolveSessionRolePolicy,
  type SessionRolePolicy,
} from "@/lib/session/policy";
import { loginHrefWithReturn } from "@/lib/modules/paths";
import { withAuthReason } from "@/lib/session/auth-reasons";
import type { SessionUiPhase } from "@/lib/session/phases";

type SessionContinuityState = {
  expiresAtMs: number | null;
  phase: SessionUiPhase;
  warningVisible: boolean;
  secondsRemaining: number | null;
  online: boolean;
  refreshing: boolean;
  policy: SessionRolePolicy;
  idleEnforced: boolean;
  continueSession: () => Promise<boolean>;
  dismissWarning: () => void;
};

const SessionContinuityContext = createContext<SessionContinuityState | null>(null);

export function useSessionContinuity() {
  const ctx = useContext(SessionContinuityContext);
  if (!ctx) {
    throw new Error("useSessionContinuity must be used within SessionContinuityProvider");
  }
  return ctx;
}

export function SessionContinuityProvider({
  children,
  platformRoles = [],
  admissionsRole = null,
  isVendor = false,
  loginScopePath,
}: {
  children: ReactNode;
  platformRoles?: string[];
  admissionsRole?: string | null;
  isVendor?: boolean;
  loginScopePath?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const policy = useMemo(
    () => resolveSessionRolePolicy({ platformRoles, admissionsRole, isVendor }),
    [platformRoles, admissionsRole, isVendor],
  );
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [phase, setPhase] = useState<SessionUiPhase>("OK");
  const [warningVisible, setWarningVisible] = useState(false);
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [online, setOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const clientRef = useRef<ReturnType<typeof createBrowserSupabaseClient> | null>(null);
  const refreshInFlight = useRef(false);
  const dismissedUntilMs = useRef(0);

  const ensureClient = useCallback(() => {
    if (!isPublicSupabaseConfigured()) return null;
    if (!clientRef.current) {
      clientRef.current = createBrowserSupabaseClient();
    }
    return clientRef.current;
  }, []);

  const applySessionExpiry = useCallback((expiresAt: number | undefined | null) => {
    if (!expiresAt || !Number.isFinite(expiresAt)) {
      setExpiresAtMs(null);
      return;
    }
    setExpiresAtMs(expiresAt * 1000);
  }, []);

  const continueSession = useCallback(async () => {
    const client = ensureClient();
    if (!client) return false;
    if (refreshInFlight.current) return false;
    refreshInFlight.current = true;
    setRefreshing(true);
    setPhase("REFRESHING");
    try {
      const { data, error } = await client.auth.refreshSession();
      if (error || !data.session) {
        setPhase("REFRESH_FAILED");
        setWarningVisible(true);
        const next = loginScopePath || pathname || "/";
        const href = withAuthReason(loginHrefWithReturn(next), "session_expired");
        router.replace(href);
        return false;
      }
      applySessionExpiry(data.session.expires_at ?? null);
      setPhase("OK");
      setWarningVisible(false);
      router.refresh();
      return true;
    } catch {
      setPhase("REFRESH_FAILED");
      setWarningVisible(true);
      return false;
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [applySessionExpiry, ensureClient, loginScopePath, pathname, router]);

  useEffect(() => {
    const maybeClient = ensureClient();
    if (!maybeClient) return;
    const supabase = maybeClient;
    let cancelled = false;

    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      applySessionExpiry(data.session?.expires_at ?? null);
      if (!data.session) {
        setPhase("REFRESH_FAILED");
        setWarningVisible(true);
      } else {
        setPhase("OK");
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "SIGNED_OUT") {
        setExpiresAtMs(null);
        setPhase("SIGNED_OUT");
        setWarningVisible(false);
        return;
      }
      applySessionExpiry(session?.expires_at ?? null);
      if (session) setPhase("OK");
    });

    async function syncFromClient(active: typeof supabase) {
      const { data } = await active.auth.getSession();
      if (cancelled) return;
      applySessionExpiry(data.session?.expires_at ?? null);
      if (!data.session) {
        // No recoverable refresh path — true session end, not token countdown.
        setPhase("REFRESH_FAILED");
        setWarningVisible(true);
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void syncFromClient(supabase);
    }, SESSION_CLIENT_REFRESH_INTERVAL_MS);

    function onVisibility() {
      if (document.visibilityState !== "visible") return;
      void syncFromClient(supabase);
    }

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);

    return () => {
      cancelled = true;
      subscription.unsubscribe();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, [applySessionExpiry, ensureClient]);

  useEffect(() => {
    function syncOnline() {
      const next = navigator.onLine;
      setOnline(next);
      if (!next) {
        setPhase("OFFLINE");
        setWarningVisible(true);
        return;
      }
      setPhase((prev) => {
        if (prev !== "OFFLINE") return prev;
        setWarningVisible(false);
        return "OK";
      });
    }
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setClockMs(now);
      if (expiresAtMs == null) return;
      if (phase === "REFRESH_FAILED" || phase === "SIGNED_OUT" || phase === "OFFLINE") return;
      const remainingMs = expiresAtMs - now;
      if (remainingMs <= 0) {
        // Access token clock hit zero — attempt silent renew; do NOT claim logout yet.
        setPhase("ACCESS_TOKEN_EXPIRING");
        if (!refreshInFlight.current) {
          void continueSession().then((ok) => {
            if (!ok) setPhase("REFRESH_FAILED");
          });
        }
        return;
      }
      if (remainingMs <= SESSION_WARNING_LEAD_MS) {
        setPhase("ACCESS_TOKEN_EXPIRING");
        if (now >= dismissedUntilMs.current) setWarningVisible(true);
        if (remainingMs <= SESSION_WARNING_LEAD_MS / 2 && !refreshInFlight.current) {
          void continueSession();
        }
      } else if (phase === "ACCESS_TOKEN_EXPIRING") {
        setPhase("OK");
        setWarningVisible(false);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [continueSession, expiresAtMs, phase]);

  const secondsRemaining =
    expiresAtMs == null ? null : Math.max(0, Math.ceil((expiresAtMs - clockMs) / 1000));

  const value = useMemo<SessionContinuityState>(
    () => ({
      expiresAtMs,
      phase,
      warningVisible:
        phase === "REFRESH_FAILED" ||
        phase === "OFFLINE" ||
        (phase === "ACCESS_TOKEN_EXPIRING" && warningVisible) ||
        (phase === "REFRESHING" && warningVisible),
      secondsRemaining,
      online,
      refreshing,
      policy,
      idleEnforced: isIdlePolicyEnforced(),
      continueSession,
      dismissWarning: () => {
        // Dismiss only the access-token reminder — never hide a failed renew.
        if (phase === "ACCESS_TOKEN_EXPIRING" || phase === "REFRESHING") {
          dismissedUntilMs.current = Date.now() + SESSION_WARNING_LEAD_MS;
          setWarningVisible(false);
        }
      },
    }),
    [
      continueSession,
      expiresAtMs,
      online,
      phase,
      policy,
      refreshing,
      secondsRemaining,
      warningVisible,
    ],
  );

  return (
    <SessionContinuityContext.Provider value={value}>
      {children}
    </SessionContinuityContext.Provider>
  );
}
