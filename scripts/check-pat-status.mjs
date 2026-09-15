import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const file = path.resolve(".env.local");
const map = {};
for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
}

const token = map.SUPABASE_ACCESS_TOKEN || "";
if (!token.startsWith("sbp_")) {
  console.log("token_class=MISSING_OR_INVALID");
  process.exit(0);
}

const res = await fetch("https://api.supabase.com/v1/projects/ulfpefapjpglqrqbmgxp", {
  headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
});
console.log(`project_status=${res.status}`);
if (res.status === 200) {
  const data = await res.json();
  console.log(`project_name=${data.name || "present"}`);
  console.log(`project_region=${data.region || "unknown"}`);
  console.log(`project_status_field=${data.status || "unknown"}`);
} else {
  const text = await res.text();
  const safe = text.replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]").slice(0, 400);
  console.log(`error_body=${safe}`);
}
