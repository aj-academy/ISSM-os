import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  INITIAL_CONNECTIVITY_STATE,
  connectivityModalOpen,
  reduceConnectivity,
} from "@/lib/ux/connectivity";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("connectivity status", () => {
  it("opens the offline modal immediately and does not treat a later stale health success as online", () => {
    const offline = reduceConnectivity(INITIAL_CONNECTIVITY_STATE, { type: "browser-offline" });
    expect(offline.phase).toBe("offline");
    expect(connectivityModalOpen(offline.phase)).toBe(true);
    expect(reduceConnectivity(offline, { type: "health-ok" }).phase).toBe("offline");
  });

  it("verifies after the browser online event and announces restoration only then", () => {
    const offline = reduceConnectivity(INITIAL_CONNECTIVITY_STATE, { type: "browser-offline" });
    const verifying = reduceConnectivity(offline, { type: "browser-online" });
    expect(verifying.phase).toBe("verifying");
    const restored = reduceConnectivity(verifying, { type: "health-ok" });
    expect(restored.phase).toBe("restored");
    expect(reduceConnectivity(restored, { type: "dismiss-restored" }).phase).toBe("online");
  });

  it("keeps a healthy startup quiet and separates a failed health check from browser offline", () => {
    expect(reduceConnectivity(INITIAL_CONNECTIVITY_STATE, { type: "health-ok", initial: true }).phase).toBe(
      "online",
    );
    const unreachable = reduceConnectivity(INITIAL_CONNECTIVITY_STATE, { type: "health-failed", initial: true });
    expect(unreachable).toEqual({ phase: "unreachable", reason: "health" });
    expect(reduceConnectivity(unreachable, { type: "dismiss-unreachable" }).phase).toBe("degraded");
  });

  it("does not start another check when the browser repeats online while already online", () => {
    expect(reduceConnectivity(INITIAL_CONNECTIVITY_STATE, { type: "browser-online" })).toEqual(
      INITIAL_CONNECTIVITY_STATE,
    );
  });

  it("mounts one root monitor and does not poll health", () => {
    const layout = read("src/app/layout.tsx");
    const monitor = read("src/components/ux/connectivity-monitor.tsx");
    const probe = read("src/lib/ux/connectivity.ts");
    expect(layout.match(/<ConnectivityMonitor \/>/g)).toHaveLength(1);
    expect(monitor).not.toContain("setInterval");
    expect(monitor).toContain("checkApplicationHealth");
    expect(probe).toContain("/api/health");
    expect(probe).not.toContain("setInterval");
    expect(read("src/proxy.ts")).toContain("api/health");
    const proxy = read("src/proxy.ts");
    const matcher = proxy.match(/matcher:\s*\[\s*"([^"]+)"/);
    expect(matcher?.[1]).toBeTruthy();
    const pattern = new RegExp(`^${matcher![1]}$`);
    expect(pattern.test("/api/health")).toBe(false);
    expect(pattern.test("/api/notifications")).toBe(false);
    expect(pattern.test("/login")).toBe(true);
    expect(pattern.test("/admissions/leads")).toBe(true);
    expect(proxy).toContain('pathname === "/sw.js"');
    expect(proxy).toContain("isAuthExemptPath");
  });
});
