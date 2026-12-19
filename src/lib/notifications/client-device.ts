"use client";

export type NotificationPlatform =
  | "DESKTOP_WEB"
  | "ANDROID_WEB"
  | "IOS_PWA"
  | "WEB"
  | "OTHER";

export const DEVICE_ID_STORAGE_KEY = "issm.notifications.deviceId";
export const NOTIFICATIONS_LOGOUT_EVENT = "issm:notifications-logout-cleanup";

export function getOrCreateNotificationDeviceId(): string {
  if (typeof window === "undefined") return "server-render";
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9._:-]{8,128}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `ephemeral-${Date.now().toString(36)}`;
  }
}

export function readExistingNotificationDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    return existing && /^[a-zA-Z0-9._:-]{8,128}$/.test(existing) ? existing : null;
  } catch {
    return null;
  }
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches)
  );
}

export function detectDevicePushProfile(): {
  platform: NotificationPlatform;
  deviceLabel: string;
  userAgentSummary: string;
  isIosNonStandalone: boolean;
  pushSupported: boolean;
} {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      platform: "WEB",
      deviceLabel: "Browser",
      userAgentSummary: "Unknown",
      isIosNonStandalone: false,
      pushSupported: false,
    };
  }

  const ua = navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const standalone = isStandalonePwa();

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  let os = "Device";
  if (isIos) os = standalone ? "iPhone PWA" : "iOS";
  else if (isAndroid) os = standalone ? "Android PWA" : "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  const platform: NotificationPlatform = isIos
    ? "IOS_PWA"
    : isAndroid
      ? "ANDROID_WEB"
      : /Windows|Macintosh|Mac OS X|Linux/i.test(ua)
        ? "DESKTOP_WEB"
        : "WEB";

  const pushSupported =
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window;

  return {
    platform,
    deviceLabel: `${browser} on ${os}`,
    userAgentSummary: `${browser}/${os}${standalone ? "/standalone" : "/tab"}`,
    isIosNonStandalone: isIos && !standalone,
    pushSupported,
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function clearNotificationClientCaches(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_LOGOUT_EVENT));
  } catch {
    // ignore
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith("issm.notifications.")) keysToRemove.push(key);
    }
    for (const key of keysToRemove) window.sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Executed right before logoutAction so the user's server session can still
 * authenticate the push revocation request on this device, and the browser's
 * PushManager subscription is unsubscribed locally before /sw.js is torn down.
 * Bounded timeout ensures logout never hangs when offline.
 */
export async function revokeDevicePushBeforeSignOut(): Promise<void> {
  clearNotificationClientCaches();
  if (typeof window === "undefined") return;

  const deviceId = readExistingNotificationDeviceId();

  if ("serviceWorker" in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          if (!reg.pushManager) return;
          const sub = await reg.pushManager.getSubscription();
          if (sub) {
            await sub.unsubscribe().catch(() => false);
          }
        }),
      );
    } catch {
      // Best-effort browser unsubscribe.
    }
  }

  if (deviceId) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2000);
    try {
      await fetch("/api/notifications/push/logout-revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId }),
        signal: controller.signal,
      });
    } catch {
      // Offline or session already expired — do not block sign-out.
    } finally {
      window.clearTimeout(timer);
    }
  }
}
