import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const file = path.resolve(".env.local");
console.log(`env_local_exists=${existsSync(file)}`);
if (!existsSync(file)) process.exit(0);

const map = {};
for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  const k = line.slice(0, i).trim();
  const v = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  map[k] = v;
}

function classify(v) {
  if (!v) return "EMPTY";
  if (v.startsWith("sbp_")) return "PAT_PREFIX";
  if (v.startsWith("sb_publishable_")) return "PUBLISHABLE_PREFIX";
  if (v.startsWith("sb_secret_")) return "SECRET_PREFIX";
  if (v.startsWith("eyJ")) return "JWT_LIKE";
  if (v.startsWith("https://")) return "HTTPS_URL";
  if (v.startsWith("http://")) return "HTTP_URL";
  return "OTHER";
}

const keys = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_ACCESS_TOKEN",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_APP_URL",
  "CRON_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "RESEND_WEBHOOK_SECRET",
];

for (const k of keys) {
  const present = Object.hasOwn(map, k);
  const v = map[k] || "";
  console.log(`${k} present=${present} class=${classify(v)} length=${v.length}`);
}

const extra = Object.keys(map).filter((k) => !keys.includes(k) && !k.startsWith("E2E_"));
const e2e = Object.keys(map).filter((k) => k.startsWith("E2E_"));
console.log(`extra_non_e2e_keys=${extra.join(",") || "(none)"}`);
console.log(`e2e_key_names=${e2e.join(",") || "(none)"}`);

const url = map.NEXT_PUBLIC_SUPABASE_URL || "";
const match = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i);
console.log(`project_ref=${match ? match[1] : url.startsWith("https://") ? "URL_PRESENT_NONSTANDARD" : "MISSING"}`);
