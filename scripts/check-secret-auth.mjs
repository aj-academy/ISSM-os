import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const file = path.resolve(".env.local");
const map = {};
for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
}

const url = (map.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const secret = map.SUPABASE_SECRET_KEY || "";
const publishable = map.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const pat = map.SUPABASE_ACCESS_TOKEN || "";
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/eyJ[A-Za-z0-9._-]+/g, "[REDACTED]")
    .slice(0, 180);
}

async function ping(label, target, headers) {
  const res = await fetch(target, { headers });
  const body = redact(await res.text());
  console.log(`${label}=${res.status} body=${body || "empty"}`);
}

if (!url.startsWith("https://")) {
  console.log("url=MISSING");
  process.exit(1);
}

assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [url, `https://${PROJECT_REF}.supabase.co`, map.SUPABASE_DB_URL].filter(
    (value) => typeof value === "string" && value.trim() !== "",
  ),
});

await ping("publishable_health_both", `${url}/auth/v1/health`, {
  apikey: publishable,
  Authorization: `Bearer ${publishable}`,
});
await ping("secret_health_both", `${url}/auth/v1/health`, {
  apikey: secret,
  Authorization: `Bearer ${secret}`,
});
await ping("secret_health_apikey_only", `${url}/auth/v1/health`, {
  apikey: secret,
});
await ping("secret_rest_both", `${url}/rest/v1/roles?select=code&limit=1`, {
  apikey: secret,
  Authorization: `Bearer ${secret}`,
  Accept: "application/json",
});
await ping("secret_rest_apikey_only", `${url}/rest/v1/roles?select=code&limit=1`, {
  apikey: secret,
  Accept: "application/json",
});
await ping("secret_admin_both", `${url}/auth/v1/admin/users?page=1&per_page=1`, {
  apikey: secret,
  Authorization: `Bearer ${secret}`,
});
await ping("secret_admin_apikey_only", `${url}/auth/v1/admin/users?page=1&per_page=1`, {
  apikey: secret,
});
await ping("secret_rest_ua_node", `${url}/rest/v1/roles?select=code&limit=1`, {
  apikey: secret,
  Accept: "application/json",
  "User-Agent": "node",
});
await ping("secret_rest_ua_server", `${url}/rest/v1/roles?select=code&limit=1`, {
  apikey: secret,
  Accept: "application/json",
  "User-Agent": "ISSM-server/1.0",
});
await ping("secret_health_ua_node", `${url}/auth/v1/health`, {
  apikey: secret,
  "User-Agent": "node",
});

if (pat.startsWith("sbp_")) {
  const keysRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/api-keys`, {
    headers: { Authorization: `Bearer ${pat}`, Accept: "application/json" },
  });
  console.log(`api_keys_meta=${keysRes.status}`);
  if (keysRes.ok) {
    const keys = await keysRes.json();
    const list = Array.isArray(keys) ? keys : [];
    console.log(`api_keys_count=${list.length}`);
    for (const key of list) {
      const type = key.type || key.name || "unknown";
      const prefix = key.prefix || "";
      const name = key.name || "";
      const revealed = typeof key.api_key === "string" && key.api_key.length > 0;
      const localSecretPrefixMatch = prefix && secret.startsWith(prefix);
      const localPublishablePrefixMatch = prefix && publishable.startsWith(prefix);
      console.log(
        `key_meta type=${type} name=${name} prefix_len=${prefix.length} has_value=${revealed} local_secret_prefix_match=${localSecretPrefixMatch} local_publishable_prefix_match=${localPublishablePrefixMatch}`,
      );
    }
  } else {
    console.log(`api_keys_body=${redact(await keysRes.text())}`);
  }
}
