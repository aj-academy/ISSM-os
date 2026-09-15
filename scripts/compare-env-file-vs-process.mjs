import { existsSync, readFileSync } from "node:fs";

const map = {};
if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
}

const keys = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "E2E_SUPER_ADMIN_EMAIL",
  "E2E_SUPER_ADMIN_PASSWORD",
];

for (const key of keys) {
  const file = map[key] || "";
  const proc = process.env[key] || "";
  console.log(
    `${key} file_len=${file.length} proc_len=${proc.length} same=${file === proc} proc_defined=${process.env[key] !== undefined}`,
  );
}
