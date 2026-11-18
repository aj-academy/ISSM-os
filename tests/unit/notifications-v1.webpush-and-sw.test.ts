import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  buildVapidJwt,
  encryptWebPushPayload,
  isValidPushEndpointUrl,
  sendWebPushMessage,
} from "@/server/services/notifications/web-push-crypto";

function toBase64Url(buf: Buffer) {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generateTestEcdhKeys() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pubJwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const privJwk = privateKey.export({ format: "jwk" }) as { d: string };
  const x = Buffer.from(pubJwk.x, "base64url");
  const y = Buffer.from(pubJwk.y, "base64url");
  const uncompressed = Buffer.concat([Buffer.from([0x04]), x, y]);
  return {
    publicKey: toBase64Url(uncompressed),
    privateKey: privJwk.d,
  };
}

describe("Web Push VAPID & RFC 8291 encryption", () => {
  it("validates push endpoints against SSRF and non-HTTPS URLs", () => {
    expect(isValidPushEndpointUrl("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isValidPushEndpointUrl("https://web.push.apple.com/Q123")).toBe(true);
    expect(isValidPushEndpointUrl("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isValidPushEndpointUrl("https://localhost:3000/push")).toBe(false);
    expect(isValidPushEndpointUrl("https://127.0.0.1/push")).toBe(false);
    expect(isValidPushEndpointUrl("https://169.254.169.254/latest")).toBe(false);
  });

  it("signs a valid ES256 VAPID JWT and encrypts aes128gcm payload", () => {
    const vapid = generateTestEcdhKeys();
    const sub = generateTestEcdhKeys();
    const authSecret = toBase64Url(randomBytes(16));

    const jwt = buildVapidJwt({
      audience: "https://fcm.googleapis.com",
      subject: "mailto:notifications@issm.in",
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
      nowSeconds: 1_700_000_000,
    });
    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);
    expect(Buffer.from(parts[2]!, "base64url")).toHaveLength(64);

    const encrypted = encryptWebPushPayload({
      payload: JSON.stringify({ title: "New lead assigned", body: "Check ISSM." }),
      p256dh: sub.publicKey,
      authSecret,
    });
    // 16 salt + 4 rs + 1 idlen + 65 asPublic = 86 header bytes + ciphertext + 16 GCM tag
    expect(encrypted.byteLength).toBeGreaterThan(86 + 16);
    expect(encrypted.readUInt32BE(16)).toBe(4096);
    expect(encrypted.readUInt8(20)).toBe(65);
    expect(encrypted[21]).toBe(0x04);
  });

  it("classifies 201, 410 expired, and 503 retryable responses", async () => {
    const vapid = { ...generateTestEcdhKeys(), subject: "mailto:notifications@issm.in" };
    const sub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-1",
      p256dh: generateTestEcdhKeys().publicKey,
      authSecret: toBase64Url(randomBytes(16)),
    };

    const okRes = await sendWebPushMessage({
      subscription: sub,
      payload: { title: "Alert" },
      vapid,
      fetchImpl: async () => new Response(null, { status: 201 }),
    });
    expect(okRes).toEqual({ ok: true, statusCode: 201 });

    const goneRes = await sendWebPushMessage({
      subscription: sub,
      payload: { title: "Alert" },
      vapid,
      fetchImpl: async () => new Response(null, { status: 410 }),
    });
    expect(goneRes).toEqual({
      ok: false,
      statusCode: 410,
      expired: true,
      retryable: false,
      errorCode: "HTTP_410",
    });

    const retryRes = await sendWebPushMessage({
      subscription: sub,
      payload: { title: "Alert" },
      vapid,
      fetchImpl: async () => new Response(null, { status: 503 }),
    });
    expect(retryRes).toEqual({
      ok: false,
      statusCode: 503,
      expired: false,
      retryable: true,
      errorCode: "HTTP_503",
    });
  });
});

describe("Service worker push and notificationclick handling", () => {
  function loadSwWithClients(windowClients: Array<{ focused: boolean; visibilityState: string; focus?: () => Promise<void>; navigate?: (u: string) => Promise<void> }>) {
    const listeners = new Map<string, (event: object) => void>();
    const showNotification = vi.fn(async () => {});
    const openWindow = vi.fn(async () => {});
    const matchAll = vi.fn(async () => windowClients);

    const self = {
      location: { origin: "https://issm.example", href: "https://issm.example/sw.js" },
      addEventListener(type: string, listener: (event: object) => void) {
        listeners.set(type, listener);
      },
      skipWaiting: vi.fn(async () => {}),
      registration: { showNotification },
      clients: { claim: vi.fn(async () => {}), matchAll, openWindow },
    };

    const sandbox = {
      self,
      caches: { open: async () => ({ put: async () => {}, match: async () => undefined }), keys: async () => [], delete: async () => false },
      fetch: async () => new Response("", { status: 200 }),
      Request,
      Response,
      URL,
      Headers,
    };
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8"), sandbox);

    return { listeners, showNotification, openWindow };
  }

  it("shows OS push notification when tab is closed or unfocused, and avoids duplicate popup when focused", async () => {
    const background = loadSwWithClients([]);
    let waitPromise: Promise<unknown> | undefined;
    background.listeners.get("push")?.({
      data: { json: () => ({ title: "New lead assigned", body: "Generic", url: "/api/notifications/123/open", tag: "t1" }) },
      waitUntil(p: Promise<unknown>) {
        waitPromise = p;
      },
    });
    await waitPromise;
    expect(background.showNotification).toHaveBeenCalledWith(
      "New lead assigned",
      expect.objectContaining({ body: "Generic", tag: "t1" }),
    );

    const focused = loadSwWithClients([{ focused: true, visibilityState: "visible" }]);
    let focusedPromise: Promise<unknown> | undefined;
    focused.listeners.get("push")?.({
      data: { json: () => ({ title: "New lead assigned", body: "Generic", url: "/api/notifications/123/open" }) },
      waitUntil(p: Promise<unknown>) {
        focusedPromise = p;
      },
    });
    await focusedPromise;
    expect(focused.showNotification).not.toHaveBeenCalled();
  });

  it("sanitizes click URLs to same-origin relative paths and opens or focuses ISSM", async () => {
    const sw = loadSwWithClients([]);
    let waitPromise: Promise<unknown> | undefined;
    sw.listeners.get("notificationclick")?.({
      notification: {
        close: vi.fn(),
        data: { url: "https://evil.example/phish" },
      },
      waitUntil(p: Promise<unknown>) {
        waitPromise = p;
      },
    });
    await waitPromise;
    expect(sw.openWindow).toHaveBeenCalledWith("https://issm.example/admissions/notifications");
  });
});
