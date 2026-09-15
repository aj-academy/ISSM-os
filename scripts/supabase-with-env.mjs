import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

function loadLocalEnv() {
  const file = path.resolve(".env.local");
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    map[k] = v;
  }
  return map;
}

function redact(text) {
  if (!text) return "";
  return String(text)
    .replace(/sbp_[A-Za-z0-9]+/g, "sbp_[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "sb_secret_[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_]+/g, "sb_publishable_[REDACTED]");
}

const local = loadLocalEnv();
const env = { ...process.env, ...local };
const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("usage: node scripts/supabase-with-env.mjs <supabase args>");
  process.exit(1);
}

let spawnArgs = args;
if (args[0] === "login" && local.SUPABASE_ACCESS_TOKEN) {
  spawnArgs = ["login", "--agent", "no", "--yes", "--token", local.SUPABASE_ACCESS_TOKEN];
}

const result = spawnSync("npx", ["--yes", "supabase", ...spawnArgs], {
  env,
  encoding: "utf8",
  shell: true,
  cwd: process.cwd(),
});

process.stdout.write(redact(result.stdout ?? ""));
process.stderr.write(redact(result.stderr ?? ""));
process.exit(result.status ?? 1);
