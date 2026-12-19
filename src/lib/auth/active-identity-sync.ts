export const ACTIVE_AUTH_USER_STORAGE_KEY = "issm:active-auth-user-id";
export const ACTIVE_AUTH_BROADCAST_CHANNEL = "issm-auth-identity";
export const SIGNED_OUT_SENTINEL = "__SIGNED_OUT__";

let localSignOutInProgress = false;

/** Marks an active manual sign-out so concurrent tab/session guards do not race with reload or module-login redirects. */
export function markLocalSignOutInProgress(active = true): void {
  localSignOutInProgress = active;
}

export function isLocalSignOutInProgress(): boolean {
  return localSignOutInProgress;
}

export type ActiveAuthIdentityMessage = {
  userId: string | null;
};

/**
 * Normalize the serialized localStorage value into either a user UUID or null (signed out).
 */
export function parseStoredActiveAuthUser(rawValue: string | null): string | null {
  if (!rawValue) return null;
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed === SIGNED_OUT_SENTINEL) return null;
  return trimmed;
}

/**
 * Returns true when the browser's active authenticated user differs from the
 * user identity that originally rendered the current protected tab.
 */
export function hasActiveAuthUserChanged(
  renderedUserId: string,
  observedUserId: string | null,
): boolean {
  if (!renderedUserId) return false;
  return observedUserId !== renderedUserId;
}

/**
 * Announce the current browser tab's authenticated user (or sign-out) to all
 * other tabs in the same origin so stale tabs immediately reload instead of
 * displaying permissions from a prior account.
 */
export function broadcastActiveAuthUser(userId: string | null): void {
  if (typeof window === "undefined") return;

  const serialized = userId ?? SIGNED_OUT_SENTINEL;
  let changed = true;
  try {
    // Avoid no-op writes that still notify other tabs in some browsers.
    changed = window.localStorage.getItem(ACTIVE_AUTH_USER_STORAGE_KEY) !== serialized;
    if (changed) {
      window.localStorage.setItem(ACTIVE_AUTH_USER_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore storage quota or private-mode restrictions; BroadcastChannel and focus probe still apply.
  }

  if (!changed) return;

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(ACTIVE_AUTH_BROADCAST_CHANNEL);
      channel.postMessage({ userId } satisfies ActiveAuthIdentityMessage);
      channel.close();
    } catch {
      // Ignore BroadcastChannel failures in restricted environments.
    }
  }
}
