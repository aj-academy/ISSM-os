import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  signInDevice,
  signOutDevice,
  signOutEveryDevice,
  signedInDeviceIds,
  type DeviceSession,
} from "@/lib/auth/device-sessions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const DEVICES = ["A", "B", "C", "D", "E"] as const;

function signInAll(): DeviceSession[] {
  return DEVICES.reduce<DeviceSession[]>((current, deviceId) => signInDevice(current, deviceId), []);
}

describe("five independent synthetic device sessions", () => {
  it("keeps all five signed in, then only the device that logs out", () => {
    let sessions = signInAll();
    expect(signedInDeviceIds(sessions)).toEqual(["A", "B", "C", "D", "E"]);

    sessions = signOutDevice(sessions, "A");
    expect(signedInDeviceIds(sessions)).toEqual(["B", "C", "D", "E"]);
    expect(sessions.find((session) => session.deviceId === "A")?.signedIn).toBe(false);
  });

  it("signs out every device only through the explicit action", () => {
    const sessions = signInAll();
    expect(signedInDeviceIds(signOutEveryDevice(sessions))).toEqual([]);
    expect(signedInDeviceIds(signOutDevice(sessions, "C"))).toEqual(["A", "B", "D", "E"]);
  });

  it("does not let a second device login replace the first device's session record", () => {
    const first = signInDevice([], "A");
    const both = signInDevice(first, "B");
    expect(signedInDeviceIds(both)).toEqual(["A", "B"]);
  });
});

describe("application sign-out scope", () => {
  const auth = read("src/server/auth/actions.ts");
  const vendor = read("src/server/auth/vendor-actions.ts");
  const button = read("src/components/layout/sign-out-button.tsx");
  const logout = auth.slice(auth.indexOf("export async function logoutAction"));
  const allDevices = auth.slice(auth.indexOf("export async function signOutAllDevicesAction"));

  it("ordinary logout and failed login cleanup stay on this device", () => {
    const logoutBody = logout.slice(0, logout.indexOf("export async function signOutAllDevicesAction"));
    expect(logoutBody).toContain('options?.scope === "global" ? "global" : "local"');
    expect(logoutBody).toContain("await supabase.auth.signOut({ scope })");
    // Ordinary Sign out button forces local; global stays on the confirmed all-devices action.
    expect(button).toContain('await logoutAction({ scope: "local" })');
    expect(auth).toContain('await supabase.auth.signOut({ scope: "local" })');
    expect(vendor).toContain('await supabase.auth.signOut({ scope: "local" })');
    expect(vendor).not.toContain('scope: "global"');
  });

  it("global revocation is a confirmed action, not the Sign out button", () => {
    expect(allDevices).toContain('signOut({ scope: "global" })');
    expect(button).toContain("signOutAllDevicesAction");
    expect(button).toContain("useIssmConfirm");
    expect(button).toContain("Sign out all devices");
    expect(button).toContain('await logoutAction({ scope: "local" })');
    expect(button).not.toContain("onClick={signOutAllDevicesAction}");
  });

  it("no competing signOut path uses the default global scope", () => {
    expect(auth.match(/\.signOut\(/g)?.length).toBeGreaterThanOrEqual(3);
    expect(auth).not.toMatch(/\.signOut\(\s*\)/);
    expect(vendor).not.toMatch(/\.signOut\(\s*\)/);
  });

  it("does not describe a workspace load failure as invalid credentials", () => {
    expect(auth).toContain("This was not an invalid password.");
    expect(vendor).toContain("This was not an invalid password.");
    expect(vendor).toContain("You do not have access to the vendor portal.");
    const failure = auth.slice(auth.indexOf("function workspaceLoadFailure"));
    expect(failure.slice(0, failure.indexOf("export async function loginAction"))).not.toContain(
      "Invalid email or password.",
    );
  });

  it("keeps absolute lifetime on login-stamped cookies and never restarts it on continue", () => {
    expect(auth).toContain("stampSessionPolicyStart");
    expect(auth).toContain("touchSessionPolicyActivity");
    const continueSlice = auth.slice(auth.indexOf("export async function continueSessionAction"));
    expect(continueSlice).toContain("touchSessionPolicyActivity");
    expect(continueSlice).not.toContain("stampSessionPolicyStart");
    expect(read("src/server/auth/session-policy-cookies.ts")).toContain(
      "Must not be called on JWT refresh",
    );
  });
});
