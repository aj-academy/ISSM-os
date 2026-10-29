export const PWA_CACHE_PREFIX = "issm-pwa-";

export function isIssmServiceWorkerScript(scriptUrl: string): boolean {
  try {
    const url = new URL(scriptUrl, "https://issm.local");
    return url.pathname === "/sw.js";
  } catch {
    return false;
  }
}

type CacheStorageLike = {
  keys: () => Promise<string[]>;
  delete: (cacheName: string) => Promise<boolean>;
};

export type PwaRegistrationLike = {
  scriptUrl: string;
  unregister: () => Promise<boolean>;
};

export async function clearPwaCachesAndUnregister(env: {
  caches: CacheStorageLike | null;
  registrations: PwaRegistrationLike[];
}): Promise<{ deletedCaches: string[]; unregistered: number }> {
  const deletedCaches: string[] = [];
  if (env.caches) {
    const keys = await env.caches.keys();
    for (const key of keys) {
      if (!key.startsWith(PWA_CACHE_PREFIX)) continue;
      const deleted = await env.caches.delete(key);
      if (deleted) deletedCaches.push(key);
    }
  }

  let unregistered = 0;
  for (const registration of env.registrations) {
    if (!isIssmServiceWorkerScript(registration.scriptUrl)) continue;
    const done = await registration.unregister();
    if (done) unregistered += 1;
  }

  return { deletedCaches, unregistered };
}

export async function clearPwaStateAfterSignOut(): Promise<void> {
  if (typeof window === "undefined") return;

  const cacheStorage: CacheStorageLike | null =
    "caches" in window
      ? {
          keys: () => window.caches.keys(),
          delete: (cacheName) => window.caches.delete(cacheName),
        }
      : null;

  const registrations: PwaRegistrationLike[] = [];
  if ("serviceWorker" in navigator) {
    const current = await navigator.serviceWorker.getRegistrations();
    for (const registration of current) {
      const scriptUrl =
        registration.active?.scriptURL ??
        registration.waiting?.scriptURL ??
        registration.installing?.scriptURL ??
        "";
      registrations.push({
        scriptUrl,
        unregister: () => registration.unregister(),
      });
    }
  }

  await clearPwaCachesAndUnregister({ caches: cacheStorage, registrations });
}
