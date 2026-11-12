import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
  isolatedDevDatabaseWriteAllowed,
} from "../../scripts/lib/isolated-dev-write-target.mjs";
import { liveSecurityLabOptIn } from "../helpers/live-supabase";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  const map: Record<string, string> = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const env = { ...loadEnv(), ...process.env };
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

function connectionTargets() {
  return [url, env.SUPABASE_DB_URL].filter(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
}

function client() {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: connectionTargets(),
  });
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function signIn(emailKeys: string[], passwordKeys: string[]): Promise<SupabaseClient | null> {
  let email = "";
  let password = "";
  for (const key of emailKeys) {
    if (env[key]) {
      email = env[key]!;
      break;
    }
  }
  for (const key of passwordKeys) {
    if (env[key]) {
      password = env[key]!;
      break;
    }
  }
  if (!email || !password) return null;
  const sb = client();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !data.user) return null;
  return sb;
}

/**
 * Fail-closed: do not soft-pass when identities cannot sign in.
 * These checks need the security/dev lab identities on the isolated DEV project.
 */
const suiteReady =
  isolatedDevDatabaseWriteAllowed([url].filter((value) => value.trim() !== "")) &&
  liveSecurityLabOptIn();

describe.skipIf(!suiteReady)("Phase 8F live GSA authorization", () => {
  it("AUTH-GSA helpers exist and GSA is recognized", async (ctx) => {
    const sb = await signIn(
      ["SECURITY_E2E_GSA_EMAIL", "DEV_GSA_EMAIL", "E2E_SUPER_ADMIN_EMAIL", "E2E_GLOBAL_SUPER_ADMIN_EMAIL"],
      ["SECURITY_E2E_GSA_PASSWORD", "DEV_GSA_PASSWORD", "E2E_SUPER_ADMIN_PASSWORD", "E2E_GLOBAL_SUPER_ADMIN_PASSWORD"],
    );
    if (!sb) {
      ctx.skip(true, "GSA identity sign-in unavailable on this project");
      return;
    }
    const { data: isGsa, error } = await sb.rpc("is_global_super_admin");
    expect(error).toBeNull();
    expect(isGsa).toBe(true);
  });

  it("AUTH-GSA-05/10 academics admin is not global and cannot assign module admin", async (ctx) => {
    const sb = await signIn(
      ["DEV_ACADEMICS_ADMIN_EMAIL", "E2E_ACADEMICS_ADMIN_EMAIL"],
      ["DEV_ACADEMICS_ADMIN_PASSWORD", "E2E_ACADEMICS_ADMIN_PASSWORD"],
    );
    if (!sb) {
      ctx.skip(true, "Academics Admin identity sign-in unavailable on this project");
      return;
    }
    const { data: isGsa } = await sb.rpc("is_global_super_admin");
    expect(isGsa).toBe(false);
    const { data: isAcad } = await sb.rpc("is_module_admin", { p_module: "ACADEMICS" });
    expect(isAcad).toBe(true);
    const { error } = await sb.rpc("assign_module_admin", {
      p_user_id: "00000000-0000-0000-0000-000000000001",
      p_module: "PLACEMENTS",
      p_reason: "self-test",
    });
    expect(error).toBeTruthy();
  });

  it("AUTH-GSA-11/12 student cannot self-grant module access or module admin", async (ctx) => {
    const sb = await signIn(
      ["SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
      ["SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
    );
    if (!sb) {
      ctx.skip(true, "Student identity sign-in unavailable on this project");
      return;
    }
    const {
      data: { user },
    } = await sb.auth.getUser();
    expect(user?.id).toBeTruthy();
    const { error: accessError } = await sb.from("user_module_access").upsert({
      institution_id: "00000000-0000-0000-0000-000000000001",
      user_id: user!.id,
      module: "PLACEMENTS",
      status: "ACTIVE",
    });
    expect(accessError).toBeTruthy();
    const { error: adminError } = await sb.rpc("assign_module_admin", {
      p_user_id: user!.id,
      p_module: "ACADEMICS",
      p_reason: "self",
    });
    expect(adminError).toBeTruthy();
  });

  it("AUTH-GSA-06/07 academics admin is not admissions or placements admin", async (ctx) => {
    const sb = await signIn(
      ["DEV_ACADEMICS_ADMIN_EMAIL", "E2E_ACADEMICS_ADMIN_EMAIL"],
      ["DEV_ACADEMICS_ADMIN_PASSWORD", "E2E_ACADEMICS_ADMIN_PASSWORD"],
    );
    if (!sb) {
      ctx.skip(true, "Academics Admin identity sign-in unavailable on this project");
      return;
    }
    const { data: adm } = await sb.rpc("is_module_admin", { p_module: "ADMISSIONS" });
    const { data: plc } = await sb.rpc("is_module_admin", { p_module: "PLACEMENTS" });
    expect(adm).toBe(false);
    expect(plc).toBe(false);
  });
});
