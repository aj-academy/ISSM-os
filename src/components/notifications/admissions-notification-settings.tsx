"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BellOff,
  BellRing,
  CheckCircle2,
  Laptop,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  detectDevicePushProfile,
  getOrCreateNotificationDeviceId,
  urlBase64ToUint8Array,
} from "@/lib/notifications/client-device";
import {
  NOTIFICATION_SOUND_MUTE_EVENT,
  isNotificationSoundMuted,
  playNotificationArrivalBeeps,
  setNotificationSoundMuted,
} from "@/lib/notifications/arrival-beep";
import { formatNotificationTimeIst } from "@/lib/notifications/v1-config";
import type { NotificationPreferenceRow, PushDeviceItem } from "@/types/notifications";
import { cn } from "@/lib/utils";

type PermissionState = "default" | "granted" | "denied" | "unsupported";

export function AdmissionsNotificationSettings({
  enabled,
  webPushEnabled,
  vapidPublicKey,
}: {
  enabled: boolean;
  webPushEnabled: boolean;
  vapidPublicKey: string | null;
}) {
  const [permission, setPermission] = useState<PermissionState>("default");
  const [deviceId, setDeviceId] = useState<string>("");
  const [profile, setProfile] = useState<ReturnType<typeof detectDevicePushProfile> | null>(null);
  const [devices, setDevices] = useState<PushDeviceItem[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferenceRow[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [busyPush, setBusyPush] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [soundDemoPlayed, setSoundDemoPlayed] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setSoundMuted(isNotificationSoundMuted());
    });
    function onMuteChange(event: Event) {
      const detail = (event as CustomEvent<{ muted?: boolean }>).detail;
      if (typeof detail?.muted === "boolean") {
        setSoundMuted(detail.muted);
        return;
      }
      setSoundMuted(isNotificationSoundMuted());
    }
    window.addEventListener(NOTIFICATION_SOUND_MUTE_EVENT, onMuteChange);
    return () => {
      active = false;
      window.removeEventListener(NOTIFICATION_SOUND_MUTE_EVENT, onMuteChange);
    };
  }, []);

  function onPlayNotificationSound() {
    // Second click (while sound is on) mutes and stops playback.
    if (soundDemoPlayed && !soundMuted) {
      setNotificationSoundMuted(true);
      setSoundMuted(true);
      setStatusMessage("Notification sound muted.");
      setErrorMessage(null);
      return;
    }
    setNotificationSoundMuted(false);
    setSoundMuted(false);
    playNotificationArrivalBeeps({ force: true });
    setSoundDemoPlayed(true);
    setStatusMessage("Spaceline notification sound played twice. Click again to mute.");
    setErrorMessage(null);
  }

  function onToggleNotificationSoundMute() {
    const next = !soundMuted;
    setNotificationSoundMuted(next);
    setSoundMuted(next);
    setStatusMessage(next ? "Notification sound muted." : "Notification sound unmuted.");
    setErrorMessage(null);
    if (!next) {
      playNotificationArrivalBeeps({ force: true });
      setSoundDemoPlayed(true);
    }
  }

  const loadSettings = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const [prefRes, devRes] = await Promise.all([
        fetch("/api/notifications/preferences", { cache: "no-store", credentials: "same-origin" }),
        fetch("/api/notifications/push/devices", { cache: "no-store", credentials: "same-origin" }),
      ]);
      if (prefRes.ok) {
        const prefJson = (await prefRes.json()) as { preferences?: NotificationPreferenceRow[] };
        setPreferences(Array.isArray(prefJson.preferences) ? prefJson.preferences : []);
      }
      if (devRes.ok) {
        const devJson = (await devRes.json()) as { devices?: PushDeviceItem[] };
        setDevices(Array.isArray(devJson.devices) ? devJson.devices : []);
      }
    } catch {
      setErrorMessage("Could not load notification settings.");
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const detected = detectDevicePushProfile();
      setProfile(detected);
      setDeviceId(getOrCreateNotificationDeviceId());
      if (!detected.pushSupported || typeof Notification === "undefined") {
        setPermission("unsupported");
      } else {
        setPermission(Notification.permission as PermissionState);
      }
      void loadSettings();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loadSettings]);

  async function onEnablePushThisDevice() {
    if (!webPushEnabled || !vapidPublicKey) {
      setErrorMessage("Web push is not configured in this environment.");
      return;
    }
    if (!profile?.pushSupported || typeof Notification === "undefined") {
      setErrorMessage("This browser does not support Web Push notifications.");
      return;
    }

    setBusyPush(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      // Permission is ONLY requested in response to this explicit user action.
      const result = await Notification.requestPermission();
      setPermission(result as PermissionState);

      if (result !== "granted") {
        setErrorMessage(
          result === "denied"
            ? "Browser notification permission was denied. Enable notifications for this site in your browser settings and try again."
            : "Notification permission prompt was dismissed.",
        );
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const json = subscription.toJSON();
      const endpoint = json.endpoint ?? "";
      const p256dh = json.keys?.p256dh ?? "";
      const auth = json.keys?.auth ?? "";

      if (!endpoint || !p256dh || !auth) {
        setErrorMessage("Browser did not return valid Web Push subscription keys.");
        return;
      }

      const res = await fetch("/api/notifications/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          deviceId: deviceId || getOrCreateNotificationDeviceId(),
          deviceLabel: profile.deviceLabel,
          platform: profile.platform,
          userAgentSummary: profile.userAgentSummary,
          subscription: {
            endpoint,
            keys: { p256dh, auth },
          },
        }),
      });

      if (!res.ok) {
        setErrorMessage("Could not register this device for push notifications.");
        return;
      }

      setStatusMessage("Push notifications enabled for this device.");
      await loadSettings();
    } catch {
      setErrorMessage("Failed to enable browser push notifications.");
    } finally {
      setBusyPush(false);
    }
  }

  async function onToggleDevice(targetDeviceId: string, nextEnabled: boolean) {
    setErrorMessage(null);
    setStatusMessage(null);
    const res = await fetch("/api/notifications/push/devices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ deviceId: targetDeviceId, enabled: nextEnabled }),
    });
    if (res.ok) {
      const json = (await res.json()) as { devices?: PushDeviceItem[] };
      setDevices(Array.isArray(json.devices) ? json.devices : []);
      setStatusMessage(nextEnabled ? "Device push enabled." : "Device push paused.");
    } else {
      setErrorMessage("Could not update device setting.");
    }
  }

  async function onRemoveDevice(targetDeviceId: string) {
    setErrorMessage(null);
    setStatusMessage(null);

    // If removing the current device, also unsubscribe locally in PushManager.
    if (targetDeviceId === deviceId && "serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        await sub?.unsubscribe().catch(() => false);
      } catch {
        // ignore local unsubscribe error
      }
    }

    const res = await fetch("/api/notifications/push/devices", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ deviceId: targetDeviceId }),
    });
    if (res.ok) {
      const json = (await res.json()) as { devices?: PushDeviceItem[] };
      setDevices(Array.isArray(json.devices) ? json.devices : []);
      setStatusMessage("Device unsubscribed.");
    } else {
      setErrorMessage("Could not remove device subscription.");
    }
  }

  async function onSavePreferences() {
    setSavingPrefs(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/notifications/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          preferences: preferences.map((p) => ({
            category: p.category,
            inAppEnabled: p.inAppEnabled,
            pushEnabled: p.pushEnabled,
            nonCriticalEnabled: p.nonCriticalEnabled,
          })),
        }),
      });
      if (!res.ok) {
        setErrorMessage("Could not save notification preferences.");
        return;
      }
      const json = (await res.json()) as { preferences?: NotificationPreferenceRow[] };
      if (Array.isArray(json.preferences)) {
        setPreferences(json.preferences);
      }
      setStatusMessage("Notification preferences saved.");
    } catch {
      setErrorMessage("Network error while saving preferences.");
    } finally {
      setSavingPrefs(false);
    }
  }

  if (!enabled) {
    return (
      <div className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-6">
        <h1 className="m-0 text-base font-bold text-[var(--issm-navy)]">Notification Settings</h1>
        <p className="mt-2 text-sm text-[var(--issm-muted)]">
          Notifications are currently disabled for this environment.
        </p>
      </div>
    );
  }

  const currentDeviceRecord = devices.find((d) => d.deviceId === deviceId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="m-0 text-lg font-bold text-[var(--issm-navy)]">
            Notification Preferences &amp; Push Devices
          </h1>
          <p className="mt-1 text-xs text-[var(--issm-muted)]">
            Control in-app alerts, browser push notifications, and registered devices. Signing out
            automatically stops future push alerts on that device.
          </p>
        </div>
        <Link
          href="/admissions/notifications"
          className="inline-flex min-h-[36px] items-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-xs font-semibold text-[var(--issm-navy)] no-underline hover:border-[var(--issm-brand)]"
        >
          Back to Notifications
        </Link>
      </div>

      {statusMessage ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[var(--issm-radius)] border border-[var(--issm-green)]/30 bg-[var(--issm-success-soft)] px-4 py-2.5 text-xs font-medium text-[var(--issm-green)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          {statusMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-[var(--issm-radius)] border border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] px-4 py-2.5 text-xs font-medium text-[var(--issm-danger)]"
        >
          {errorMessage}
        </div>
      ) : null}

      <section className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-sm font-bold text-[var(--issm-navy)]">Notification sound</h2>
            <p className="mt-1 text-xs text-[var(--issm-muted)]">
              New in-app notifications play a Spaceline-style chime twice (Samsung Galaxy–inspired).
              Click play to hear it; click again to mute. Mute also stops arrival sounds until you
              unmute. Browsers may stay silent until you click once on the page.
            </p>
            {soundMuted ? (
              <p className="mt-2 text-xs font-semibold text-[var(--issm-danger)]">
                Sound is muted for this browser.
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={onToggleNotificationSoundMute}
              aria-pressed={soundMuted}
              data-testid="notification-sound-mute"
            >
              {soundMuted ? (
                <>
                  <VolumeX className="h-4 w-4" aria-hidden />
                  Unmute
                </>
              ) : (
                <>
                  <VolumeX className="h-4 w-4" aria-hidden />
                  Mute
                </>
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={onPlayNotificationSound}
              data-testid="notification-sound-demo"
            >
              <Volume2 className="h-4 w-4" aria-hidden />
              {soundMuted
                ? "Unmute & play"
                : soundDemoPlayed
                  ? "Click again to mute"
                  : "Play notification sound"}
            </Button>
          </div>
        </div>
      </section>

      {/* Browser Push & Current Device */}
      <section className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-sm font-bold text-[var(--issm-navy)]">
              Browser &amp; PWA Push Notifications
            </h2>
            <p className="mt-1 text-xs text-[var(--issm-muted)]">
              Push notifications use generic privacy-safe summaries (no student phone numbers or
              personal details on the lock screen). Delivery depends on browser and OS settings.
            </p>
          </div>
          <span
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
              permission === "granted"
                ? "border-[var(--issm-green)]/30 bg-[var(--issm-success-soft)] text-[var(--issm-green)]"
                : permission === "denied"
                  ? "border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] text-[var(--issm-danger)]"
                  : "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-muted)]",
            )}
          >
            Browser permission: {permission}
          </span>
        </div>

        {profile?.isIosNonStandalone ? (
          <div className="mt-3 rounded-[var(--issm-radius-control)] border border-[var(--issm-amber-border)]/40 bg-[var(--issm-warning-soft)] p-3 text-xs text-[var(--issm-amber)]">
            <strong>iPhone / iPad Safari:</strong> Web Push on iOS requires installing ISSM to your
            Home Screen first. Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>,
            then open ISSM from the Home Screen icon to enable push alerts.
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {webPushEnabled && vapidPublicKey ? (
            <Button
              type="button"
              size="sm"
              disabled={busyPush || permission === "unsupported"}
              onClick={() => void onEnablePushThisDevice()}
            >
              <BellRing className="mr-1.5 h-4 w-4" aria-hidden />
              {currentDeviceRecord?.enabled
                ? "Refresh This Device Subscription"
                : "Enable Push on This Device"}
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--issm-muted)]">
              <BellOff className="h-4 w-4" aria-hidden />
              Web Push delivery is currently turned off by administrator configuration.
            </span>
          )}
        </div>

        {/* Registered Devices */}
        <div className="mt-5 border-t border-[var(--issm-line)] pt-4">
          <h3 className="m-0 text-xs font-bold uppercase tracking-wide text-[var(--issm-muted)]">
            Registered Devices ({devices.length})
          </h3>
          {loading && devices.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--issm-muted)]">Loading devices…</p>
          ) : devices.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--issm-muted)]">
              No devices are currently registered for push notifications.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 p-0 list-none">
              {devices.map((dev) => {
                const isThisDevice = dev.deviceId === deviceId;
                const isMobile = dev.platform === "ANDROID_WEB" || dev.platform === "IOS_PWA";
                return (
                  <li
                    key={dev.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isMobile ? (
                        <Smartphone className="h-4 w-4 shrink-0 text-[var(--issm-navy)]" />
                      ) : (
                        <Laptop className="h-4 w-4 shrink-0 text-[var(--issm-navy)]" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-[var(--issm-ink)]">
                            {dev.deviceLabel}
                          </span>
                          {isThisDevice ? (
                            <span className="rounded bg-[var(--issm-brand-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--issm-brand-dark)]">
                              This device
                            </span>
                          ) : null}
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                              dev.enabled && !dev.disabledAt
                                ? "bg-[var(--issm-success-soft)] text-[var(--issm-green)]"
                                : "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
                            )}
                          >
                            {dev.enabled && !dev.disabledAt ? "Active" : "Paused"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                          Last active {formatNotificationTimeIst(dev.lastSeenAt)} IST
                          {dev.disabledReason ? ` · ${dev.disabledReason}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void onToggleDevice(dev.deviceId, !(dev.enabled && !dev.disabledAt))
                        }
                      >
                        {dev.enabled && !dev.disabledAt ? "Pause" : "Resume"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${dev.deviceLabel}`}
                        onClick={() => void onRemoveDevice(dev.deviceId)}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--issm-danger)]" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Category Preferences */}
      <section className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-sm font-bold text-[var(--issm-navy)]">
              Category Preferences
            </h2>
            <p className="mt-1 text-xs text-[var(--issm-muted)]">
              Choose which categories deliver in-app alerts, browser push alerts, and low/normal
              priority updates.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={savingPrefs || loading}
            onClick={() => void onSavePreferences()}
          >
            {savingPrefs ? "Saving…" : "Save Preferences"}
          </Button>
        </div>

        <div className="mt-4 divide-y divide-[var(--issm-line)]">
          {preferences.map((pref) => (
            <div
              key={pref.category}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--issm-ink)]">
                    {pref.label}
                  </span>
                  {pref.mandatoryInApp ? (
                    <span className="rounded bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-muted)]">
                      In-app required by policy
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pref.inAppEnabled}
                    disabled={pref.mandatoryInApp}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setPreferences((prev) =>
                        prev.map((row) =>
                          row.category === pref.category
                            ? { ...row, inAppEnabled: checked }
                            : row,
                        ),
                      );
                    }}
                  />
                  In-app
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pref.pushEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setPreferences((prev) =>
                        prev.map((row) =>
                          row.category === pref.category
                            ? { ...row, pushEnabled: checked }
                            : row,
                        ),
                      );
                    }}
                  />
                  Push
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pref.nonCriticalEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setPreferences((prev) =>
                        prev.map((row) =>
                          row.category === pref.category
                            ? { ...row, nonCriticalEnabled: checked }
                            : row,
                        ),
                      );
                    }}
                  />
                  Include non-critical
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
