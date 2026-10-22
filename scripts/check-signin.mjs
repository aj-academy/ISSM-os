import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const file = path.resolve(".env.local");
const map = {};
if (existsSync(file)) {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
}

const url = map.NEXT_PUBLIC_SUPABASE_URL || "";
const publishable = map.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const email = map.E2E_SUPER_ADMIN_EMAIL || "";
const password = map.E2E_SUPER_ADMIN_PASSWORD || "";

if (!url.startsWith("https://") || !publishable.startsWith("sb_publishable_") || !email || !password) {
  console.log("signin=NOT_CONFIGURED");
  process.exit(1);
}

assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [url, map.SUPABASE_DB_URL].filter((value) => typeof value === "string" && value.trim() !== ""),
});

const client = createClient(url, publishable, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data, error } = await client.auth.signInWithPassword({ email, password });
if (error) {
  const safe = String(error.message || "unknown")
    .replace(/sb_[a-z]+_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .slice(0, 200);
  console.log(`signin=FAIL status=${error.status ?? "none"} code=${error.code ?? "none"}`);
  console.log(`signin_error=${safe}`);
  process.exit(1);
}

console.log(`signin=OK has_session=${Boolean(data.session)} has_user=${Boolean(data.user)}`);
console.log(`user_role=${data.user?.role || "none"}`);
await client.auth.signOut();
