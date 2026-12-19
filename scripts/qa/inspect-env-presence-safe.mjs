#!/usr/bin/env node
/**
 * Reports presence/length/project-ref hints for env keys. Never prints secret values.
 */
import fs from "node:fs";

const paths = process.argv.slice(2);
if (!paths.length) {
  console.error("Usage: node scripts/qa/inspect-env-presence-safe.mjs <env-file>...");
  process.exit(1);
}

for (const p of paths) {
  if (!fs.existsSync(p)) {
    console.log(`${p}: MISSING`);
    continue;
  }
  const text = fs.readFileSync(p, "utf8");
  const keys = [...text.matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]);
  const interesting = keys.filter((k) =>
    /PROD|READONLY|DATABASE|SUPABASE|DIRECT|POOLER|DB_URL/i.test(k),
  );
  console.log(`${p}: interesting_keys=${interesting.join(",") || "(none)"}`);
  for (const k of interesting) {
    const m = text.match(new RegExp(`^${k}=(.*)$`, "m"));
    let v = (m?.[1] ?? "").trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    const has = v.length > 0;
    console.log(
      `  ${k}: present=${has} len=${has ? v.length : 0} ref_prod=${/ulfpefapjpglqrqbmgxp/.test(v)} looks_nonprod=${/qa|staging|localhost|127\.0\.0\.1/i.test(v)}`,
    );
  }
}
