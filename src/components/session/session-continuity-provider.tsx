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

type SessionContinuityState = {
  expiresAtMs: number | null;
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
  /** Used when forcing re-login after refresh failure. */
  loginScopePath?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const policy = useMemo(
    () => resolveSessionRolePolicy({ platformRoles, admissionsRole, isVendor }),
    [platformRoles, admissionsRole, isVendor],
  );
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [warningVisible, setWarningVisible] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const clientRef = useRef<ReturnType<typeof createBrowserSupabaseClient> | null>(null);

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
      setWarningVisible(false);
      setSecondsRemaining(null);
      return;
    }
    const ms = expiresAt * 1000;
    setExpiresAtMs(ms);
  }, []);

  const continueSession = useCallback(async () => {
    const client = ensureClient();
    if (!client) return false;
    setRefreshing(true);
    try {
      const { data, error } = await client.auth.refreshSession();
      if (error || !data.session) {
        const next = loginScopePath || pathname || "/";
        const href = withAuthReason(
          loginHrefWithReturn(next),
          "session_expired",
        );
        router.replace(href);
        return false;
      }
      applySessionExpiry(data.session.expires_at ?? null);
      setWarningVisible(false);
      router.refresh();
      return true;
    } catch {
      return false;
    } finally {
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
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "SIGNED_OUT") {
        setExpiresAtMs(null);
        setWarningVisible(false);
        return;
      }
      applySessionExpiry(session?.expires_at ?? null);
    });

    async function syncFromClient(active: typeof supabase) {
      const { data } = await active.auth.getSession();
      if (cancelled) return;
      applySessionExpiry(data.session?.expires_at ?? null);
      // Supabase browser client refreshes when the access token is near expiry.
      // If the refresh token is dead, surface expiry UX without a fake idle timer.
      if (!data.session) {
        setWarningVisible(true);
        setSecondsRemaining(0);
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
      setOnline(navigator.onLine);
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
    if (expiresAtMs == null) {
      setSecondsRemaining(null);
      setWarningVisible(false);
      return;
    }

    const tick = () => {
      const remainingMs = expiresAtMs - Date.now();
      if (remainingMs <= 0) {
        setSecondsRemaining(0);
        setWarningVisible(true);
        return;
      }
      setSecondsRemaining(Math.ceil(remainingMs / 1000));
      // Only show a real countdown when a real JWT deadline is known.
      setWarningVisible(remainingMs <= SESSION_WARNING_LEAD_MS);
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [expiresAtMs]);

  const value = useMemo<SessionContinuityState>(
    () => ({
      expiresAtMs,
      warningVisible,
      secondsRemaining,
      online,
      refreshing,
      policy,
      idleEnforced: isIdlePolicyEnforced(),
      continueSession,
      dismissWarning: () => setWarningVisible(false),
    }),
    [
      continueSession,
      expiresAtMs,
      online,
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
