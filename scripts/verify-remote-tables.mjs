import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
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

const url = map.NEXT_PUBLIC_SUPABASE_URL || "";
const secret = map.SUPABASE_SECRET_KEY || "";
if (!url.startsWith("https://") || !secret.startsWith("sb_secret_")) {
  console.log("client=NOT_CONFIGURED");
  process.exit(1);
}

assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [url, map.SUPABASE_DB_URL].filter((value) => typeof value === "string" && value.trim() !== ""),
});

const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const tables = [
  "institutions",
  "roles",
  "users",
  "programmes",
  "student_profiles",
  "faculty_assignments",
  "timetable_entries",
  "notifications",
  "notification_operations",
];

let ok = 0;
for (const table of tables) {
  const { error } = await admin.from(table).select("*", { count: "exact", head: true });
  if (error) {
    const raw = JSON.stringify(error);
    const msg = raw.replace(/sb_[a-z]+_[A-Za-z0-9_]+/g, "[REDACTED]").replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]").slice(0, 240);
    console.log(`table=${table} status=MISSING ${msg}`);
  } else {
    console.log(`table=${table} status=OK`);
    ok += 1;
  }
}

const { data: settings } = await admin.from("app_settings").select("key").eq("key", "email.events").maybeSingle();
console.log(`email_events_row=${settings ? "PRESENT" : "MISSING"}`);
console.log(`tables_ok=${ok}/${tables.length}`);
