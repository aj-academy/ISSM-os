import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import {
  clearPwaCachesAndUnregister,
  isIssmServiceWorkerScript,
  PWA_CACHE_PREFIX,
} from "@/components/pwa/clear-pwa-state";
import {
  shouldReloadForControllerChange,
  shouldShowUpdateReady,
} from "@/components/pwa/update-flow";

const ORIGIN = "https://issm.example";
const root = process.cwd();

function readSource(relativePath: string) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

function pngSize(buffer: Buffer) {
  expect(buffer.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(buffer.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function htmlResponse(body: string, headers: Record<string, string> = {}) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
}

function pngResponse(body: string) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "image/png" },
  });
}

type RouteHandler = () => Response | Promise<Response>;

type StoredResponse = {
  url: string;
  body: string;
  status: number;
  contentType: string;
};

type FetchRequest = {
  method: string;
  url: string;
  mode?: string;
  destination?: string;
};

function createWorker(routes: Record<string, RouteHandler>) {
  const stores = new Map<string, Map<string, StoredResponse>>();
  const listeners = new Map<string, (event: object) => void>();
  const skipWaiting = vi.fn(() => Promise.resolve());
  const claim = vi.fn(() => Promise.resolve());

  function requestUrl(input: RequestInfo | URL | FetchRequest) {
    if (typeof input === "string") return new URL(input, ORIGIN).href;
    if (input instanceof URL) return input.href;
    return new URL(input.url, ORIGIN).href;
  }

  function openStore(name: string) {
    const existing = stores.get(name);
    if (existing) return existing;
    const created = new Map<string, StoredResponse>();
    stores.set(name, created);
    return created;
  }

  const caches = {
    async open(name: string) {
      const map = openStore(name);
      return {
        async put(request: RequestInfo | URL | FetchRequest, response: Response) {
          const url = requestUrl(request);
          const clone = response.clone();
          map.set(url, {
            url,
            body: await clone.text(),
            status: response.status,
            contentType: response.headers.get("content-type") ?? "",
          });
        },
        async match(request: RequestInfo | URL | FetchRequest, options?: { ignoreSearch?: boolean }) {
          const target = new URL(requestUrl(request));
          for (const [key, value] of map) {
            const stored = new URL(key);
            const samePath = stored.origin === target.origin && stored.pathname === target.pathname;
            const sameUrl = key === target.href;
            if (options?.ignoreSearch ? samePath : sameUrl) {
              return new Response(value.body, {
                status: value.status,
                headers: { "content-type": value.contentType },
              });
            }
          }
          return undefined;
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };

  async function fetchImpl(input: RequestInfo | URL | FetchRequest) {
    const pathname = new URL(requestUrl(input)).pathname;
    const handler = routes[pathname];
    if (!handler) throw new TypeError("Failed to fetch");
    return handler();
  }

  const self = {
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js` },
    addEventListener(type: string, listener: (event: object) => void) {
      listeners.set(type, listener);
    },
    skipWaiting,
    clients: { claim },
  };

  const sandbox = {
    self,
    caches,
    fetch: fetchImpl,
    Request,
    Response,
    URL,
    Headers,
  };
  vm.createContext(sandbox);
  vm.runInContext(readSource("public/sw.js"), sandbox);

  function waitEvent() {
    let waitUntilPromise: Promise<unknown> | undefined;
    return {
      waitUntil(promise: Promise<unknown>) {
        waitUntilPromise = promise;
      },
      waitUntilPromise: () => waitUntilPromise,
    };
  }

  function messageEvent(type: string) {
    return {
      data: { type },
      waitUntil() {},
      waitUntilPromise: () => undefined,
    };
  }

  function fetchEvent(request: FetchRequest) {
    let respondPromise: Promise<Response> | undefined;
    return {
      request,
      responded: false,
      respondWith(promise: Promise<Response>) {
        this.responded = true;
        respondPromise = promise;
      },
      respondPromise: () => respondPromise,
    };
  }

  async function dispatch(
    type: string,
    event: ReturnType<typeof waitEvent> | ReturnType<typeof fetchEvent> | ReturnType<typeof messageEvent>,
  ) {
    const listener = listeners.get(type);
    if (!listener) throw new Error(`Missing ${type} listener`);
    listener(event);
    const waited = "waitUntilPromise" in event ? event.waitUntilPromise() : undefined;
    if (waited) await waited;
    const response = "respondPromise" in event ? event.respondPromise() : undefined;
    return response ? await response : undefined;
  }

  function cachedUrls() {
    const urls: string[] = [];
    for (const map of stores.values()) {
      for (const url of map.keys()) urls.push(url);
    }
    return urls;
  }

  return { stores, skipWaiting, claim, dispatch, waitEvent, fetchEvent, messageEvent, cachedUrls };
}

function precacheRoutes(): Record<string, RouteHandler> {
  return {
    "/offline": () => htmlResponse("OFFLINE_SHELL"),
    "/icons/icon-192.png": () => pngResponse("icon-192"),
    "/icons/icon-512.png": () => pngResponse("icon-512"),
    "/icons/icon-512-maskable.png": () => pngResponse("icon-maskable"),
    "/issm-logo.png": () => pngResponse("logo"),
    "/manifest.webmanifest": () =>
      new Response("{}", {
        status: 200,
        headers: { "content-type": "application/manifest+json" },
      }),
  };
}

describe("PWA manifest", () => {
  it("names the installable ISSM app and stays inside the site scope", () => {
    const value = manifest();
    expect(value.name).toBe("ISSM College OS");
    expect(value.short_name).toBe("ISSM OS");
    expect(value.display).toBe("standalone");
    expect(value.start_url).toBe("/");
    expect(value.scope).toBe("/");
    expect(value.theme_color).toBe("#18265B");
    expect(value.background_color).toBe("#ffffff");
    expect(value.start_url?.startsWith(value.scope ?? "/")).toBe(true);
    expect(value.icons?.map((icon) => icon.src)).toEqual([
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-512-maskable.png",
    ]);
    expect(value.icons?.map((icon) => icon.purpose)).toEqual(["any", "any", "maskable"]);
  });
});

describe("PWA icons", () => {
  it("provides 192 and 512 png icons generated beside the original logo", () => {
    const logo = pngSize(readFileSync(path.join(root, "public/issm-logo.png")));
    expect(logo.width).toBeGreaterThan(0);
    expect(logo.height).toBeGreaterThan(0);

    const icon192 = pngSize(readFileSync(path.join(root, "public/icons/icon-192.png")));
    const icon512 = pngSize(readFileSync(path.join(root, "public/icons/icon-512.png")));
    const maskable = pngSize(readFileSync(path.join(root, "public/icons/icon-512-maskable.png")));

    expect(icon192).toEqual({ width: 192, height: 192 });
    expect(icon512).toEqual({ width: 512, height: 512 });
    expect(maskable).toEqual({ width: 512, height: 512 });
    expect(readFileSync(path.join(root, "public/icons/icon-512.png")).byteLength).toBeGreaterThan(2048);
    expect(readFileSync(path.join(root, "public/icons/icon-512-maskable.png")).byteLength).toBeGreaterThan(2048);
  });
});

describe("service worker install and activate", () => {
  it("precaches only the public shell and does not skip waiting", async () => {
    const worker = createWorker(precacheRoutes());
    await worker.dispatch("install", worker.waitEvent());
    expect(worker.skipWaiting).not.toHaveBeenCalled();
    expect(worker.cachedUrls().map((url) => new URL(url).pathname).sort()).toEqual([
      "/icons/icon-192.png",
      "/icons/icon-512-maskable.png",
      "/icons/icon-512.png",
      "/issm-logo.png",
      "/manifest.webmanifest",
      "/offline",
    ]);
  });

  it("refuses to install when a precache response is opaque", async () => {
    const routes = precacheRoutes();
    routes["/icons/icon-512.png"] = () =>
      ({
        ok: true,
        status: 200,
        type: "opaque",
        headers: new Headers({ "content-type": "image/png" }),
        clone() {
          return this;
        },
      }) as unknown as Response;
    const worker = createWorker(routes);
    await expect(worker.dispatch("install", worker.waitEvent())).rejects.toThrow(/Refusing to precache/);
    expect(worker.skipWaiting).not.toHaveBeenCalled();
  });

  it("deletes stale ISSM caches and leaves unrelated caches in place", async () => {
    const worker = createWorker(precacheRoutes());
    worker.stores.set("issm-pwa-v0", new Map([[`${ORIGIN}/offline`, {
      url: `${ORIGIN}/offline`,
      body: "stale",
      status: 200,
      contentType: "text/html",
    }]]));
    worker.stores.set("other-app", new Map());
    await worker.dispatch("activate", worker.waitEvent());
    expect(worker.stores.has("issm-pwa-v0")).toBe(false);
    expect(worker.stores.has("other-app")).toBe(true);
    expect(worker.claim).toHaveBeenCalledOnce();
    expect(worker.skipWaiting).not.toHaveBeenCalled();
  });
});

describe("sensitive URL exclusion", () => {
  it("does not intercept api, auth, downloads, or Supabase", async () => {
    const worker = createWorker(precacheRoutes());
    await worker.dispatch("install", worker.waitEvent());
    const requests: FetchRequest[] = [
      { method: "GET", url: `${ORIGIN}/api/attendance`, mode: "cors" },
      { method: "GET", url: `${ORIGIN}/API/marks`, mode: "cors" },
      { method: "POST", url: `${ORIGIN}/api/attendance`, mode: "cors" },
      { method: "GET", url: `${ORIGIN}/auth/callback`, mode: "navigate", destination: "document" },
      { method: "GET", url: "https://abc.supabase.co/rest/v1/students", mode: "cors" },
      { method: "GET", url: `${ORIGIN}/documents/offer.pdf`, mode: "navigate", destination: "document" },
    ];

    for (const request of requests) {
      const event = worker.fetchEvent(request);
      const response = await worker.dispatch("fetch", event);
      expect(event.responded).toBe(false);
      expect(response).toBeUndefined();
    }

    expect(worker.cachedUrls().some((url) => /\/api\/|\/auth\/|supabase|\.pdf/.test(url))).toBe(false);
  });

  it("does not list api or auth paths as cacheable and has no cache-first document strategy", () => {
    const source = readSource("public/sw.js");
    const precache = source.match(/const PRECACHE_PATHS = \[([\s\S]*?)\];/);
    expect(precache).not.toBeNull();
    const paths = [...(precache?.[1].matchAll(/"([^"]+)"/g) ?? [])].map((match) => match[1]);
    expect(paths.some((entry) => entry.startsWith("/api/") || entry.startsWith("/auth/"))).toBe(false);
    expect(source).not.toMatch(/sync\.register|periodicSync|backgroundSync|workbox|next-pwa/);

    const navigate = source.slice(
      source.indexOf("async function navigateNetworkOnly"),
      source.indexOf("async function networkFirstStatic"),
    );
    expect(navigate.indexOf("fetch(request)")).toBeGreaterThan(-1);
    expect(navigate.indexOf("fetch(request)")).toBeLessThan(navigate.indexOf("cache.match"));
    expect(navigate).toContain('"/offline"');
    expect(navigate).not.toContain("cache.match(request)");
  });
});

describe("authenticated document caching", () => {
  it("returns a fresh network document and does not store it", async () => {
    const routes = precacheRoutes();
    routes["/academics/student/marks"] = () =>
      htmlResponse("PRIVATE_MARKS_91", { "cache-control": "no-store", "set-cookie": "sb=session" });
    const worker = createWorker(routes);
    await worker.dispatch("install", worker.waitEvent());

    const event = worker.fetchEvent({
      method: "GET",
      url: `${ORIGIN}/academics/student/marks`,
      mode: "navigate",
      destination: "document",
    });
    const response = await worker.dispatch("fetch", event);
    expect(await response?.text()).toBe("PRIVATE_MARKS_91");
    expect(worker.cachedUrls().some((url) => url.includes("/academics/student/marks"))).toBe(false);
    expect(worker.cachedUrls().some((url) => url.includes("PRIVATE_MARKS"))).toBe(false);
  });

  it("does not keep a previously loaded private document for a later failure", async () => {
    let online = true;
    const routes = precacheRoutes();
    routes["/academics/student/marks"] = () => {
      if (!online) throw new TypeError("Failed to fetch");
      return htmlResponse("PRIVATE_MARKS_91");
    };
    const worker = createWorker(routes);
    await worker.dispatch("install", worker.waitEvent());

    const first = worker.fetchEvent({
      method: "GET",
      url: `${ORIGIN}/academics/student/marks?student=SECRETTOKEN`,
      mode: "navigate",
      destination: "document",
    });
    expect(await (await worker.dispatch("fetch", first))?.text()).toBe("PRIVATE_MARKS_91");

    online = false;
    const second = worker.fetchEvent({
      method: "GET",
      url: `${ORIGIN}/academics/student/marks?student=SECRETTOKEN`,
      mode: "navigate",
      destination: "document",
    });
    const offline = await worker.dispatch("fetch", second);
    const body = await offline?.text();
    expect(body).toBe("OFFLINE_SHELL");
    expect(body).not.toContain("PRIVATE_MARKS_91");
    expect(body).not.toContain("SECRETTOKEN");
  });

  it("serves a cached public icon when the network fails and ignores a no-store logo response", async () => {
    const routes = precacheRoutes();
    const worker = createWorker(routes);
    await worker.dispatch("install", worker.waitEvent());

    routes["/icons/icon-192.png"] = () => {
      throw new TypeError("Failed to fetch");
    };
    routes["/issm-logo.png"] = () =>
      new Response("SESSION_LOGO", {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "private, no-store",
          "set-cookie": "sb=session",
        },
      });

    const icon = await worker.dispatch(
      "fetch",
      worker.fetchEvent({
        method: "GET",
        url: `${ORIGIN}/icons/icon-192.png`,
        mode: "same-origin",
        destination: "image",
      }),
    );
    expect(await icon?.text()).toBe("icon-192");

    const logo = await worker.dispatch(
      "fetch",
      worker.fetchEvent({
        method: "GET",
        url: `${ORIGIN}/issm-logo.png`,
        mode: "same-origin",
        destination: "image",
      }),
    );
    expect(await logo?.text()).toBe("SESSION_LOGO");
    const logoEntry = [...(worker.stores.get("issm-pwa-v1")?.values() ?? [])].find((entry) =>
      entry.url.endsWith("/issm-logo.png"),
    );
    expect(logoEntry?.body).toBe("logo");
  });
});

describe("logout and unregister", () => {
  it("deletes only ISSM caches and unregisters only /sw.js", async () => {
    const unregistered: string[] = [];
    const result = await clearPwaCachesAndUnregister({
      caches: {
        keys: async () => ["issm-pwa-v1", "issm-pwa-v0", "other-app"],
        delete: async (cacheName) => cacheName.startsWith(PWA_CACHE_PREFIX),
      },
      registrations: [
        {
          scriptUrl: "https://issm.example/sw.js",
          unregister: async () => {
            unregistered.push("/sw.js");
            return true;
          },
        },
        {
          scriptUrl: "https://issm.example/sw.js?v=2",
          unregister: async () => {
            unregistered.push("/sw.js?v=2");
            return true;
          },
        },
        {
          scriptUrl: "https://issm.example/vendor/helper.js",
          unregister: async () => {
            unregistered.push("helper");
            return true;
          },
        },
      ],
    });

    expect(result.deletedCaches).toEqual(["issm-pwa-v1", "issm-pwa-v0"]);
    expect(result.unregistered).toBe(2);
    expect(unregistered).toEqual(["/sw.js", "/sw.js?v=2"]);
    expect(isIssmServiceWorkerScript("https://issm.example/sw.js.bak")).toBe(false);
  });

  it("clears PWA state only after sign-out succeeds", () => {
    const source = readSource("src/components/layout/sign-out-button.tsx");
    const logoutAt = source.indexOf('await logoutAction({ scope: "local" })');
    const clearAt = source.indexOf("await clearPwaStateAfterSignOut()");
    const replaceAt = source.indexOf('router.replace("/login?reason=signed_out")');
    expect(logoutAt).toBeGreaterThan(-1);
    expect(clearAt).toBeGreaterThan(logoutAt);
    expect(replaceAt).toBeGreaterThan(clearAt);
    expect(readSource("src/components/pwa/clear-pwa-state.ts")).toContain(PWA_CACHE_PREFIX);
    expect(readSource("public/sw.js")).toContain(`const CACHE_PREFIX = "${PWA_CACHE_PREFIX}";`);
  });
});

describe("update lifecycle", () => {
  it("shows one update control only while a waiting worker is ready and the user has not accepted it", () => {
    expect(
      shouldShowUpdateReady({
        hasController: true,
        hasWaitingWorker: true,
        userRequestedUpdate: false,
      }),
    ).toBe(true);
    expect(
      shouldShowUpdateReady({
        hasController: false,
        hasWaitingWorker: true,
        userRequestedUpdate: false,
      }),
    ).toBe(false);
    expect(
      shouldShowUpdateReady({
        hasController: true,
        hasWaitingWorker: true,
        userRequestedUpdate: true,
      }),
    ).toBe(false);
    expect(shouldReloadForControllerChange(false)).toBe(false);
    expect(shouldReloadForControllerChange(true)).toBe(true);
  });

  it("skips waiting only when the update message is received", async () => {
    const worker = createWorker(precacheRoutes());
    await worker.dispatch("message", worker.messageEvent("IGNORE"));
    expect(worker.skipWaiting).not.toHaveBeenCalled();
    await worker.dispatch("message", worker.messageEvent("SKIP_WAITING"));
    expect(worker.skipWaiting).toHaveBeenCalledOnce();
    expect(readSource("src/components/pwa/pwa-register.tsx")).toContain("Update ready");
    expect(readSource("src/components/pwa/pwa-register.tsx")).toContain("shouldReloadForControllerChange");
  });
});

describe("offline fallback", () => {
  it("serves the generic offline page when navigation fails", async () => {
    const worker = createWorker(precacheRoutes());
    await worker.dispatch("install", worker.waitEvent());
    const event = worker.fetchEvent({
      method: "GET",
      url: `${ORIGIN}/placements/drives`,
      mode: "navigate",
      destination: "document",
    });
    const response = await worker.dispatch("fetch", event);
    expect(await response?.text()).toBe("OFFLINE_SHELL");
  });

  it("keeps the offline page free of session and record access", () => {
    const source = readSource("src/app/offline/page.tsx");
    expect(source).toContain('export const dynamic = "force-static"');
    expect(source).toContain("You are offline");
    expect(source).not.toMatch(/from ["']@\/|supabase|cookies\(|headers\(|createClient|logoutAction|use client/);
    expect(source).toContain('href="/"');
  });
});

describe("standalone navigation", () => {
  it("passes an in-scope online navigation through unchanged", async () => {
    const routes = precacheRoutes();
    routes["/"] = () => htmlResponse("HOME_SHELL");
    const worker = createWorker(routes);
    await worker.dispatch("install", worker.waitEvent());
    const event = worker.fetchEvent({
      method: "GET",
      url: `${ORIGIN}/`,
      mode: "navigate",
      destination: "document",
    });
    const response = await worker.dispatch("fetch", event);
    expect(await response?.text()).toBe("HOME_SHELL");
    expect(worker.cachedUrls().some((url) => new URL(url).pathname === "/")).toBe(false);
  });
});

describe("production build compatibility", () => {
  it("keeps the hand-written worker and the existing Next redirects", () => {
    const pkg = JSON.parse(readSource("package.json")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies["next-pwa"]).toBeUndefined();
    expect(pkg.dependencies.workbox).toBeUndefined();
    const config = readSource("next.config.ts");
    expect(config).toContain('source: "/super-admin"');
    expect(config).toContain('source: "/academics/student"');
    const worker = readSource("public/sw.js");
    expect(worker).not.toMatch(/^import /m);
    const layout = readSource("src/app/layout.tsx");
    expect(layout).toContain("<PwaRegister />");
    expect(layout).toContain('url: "/icons/icon-192.png"');
    expect(layout).toContain('themeColor: "#283068"');
    expect(layout).toContain("antialiased");
  });
});
