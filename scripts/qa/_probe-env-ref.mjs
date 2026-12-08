import { readFileSync } from "node:fs";

const paths = process.argv.slice(2);
for (const p of paths) {
  try {
    const t = readFileSync(p, "utf8");
    const m = t.match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m);
    const url = (m && m[1] ? m[1] : "").trim();
    const ref = (url.match(/https:\/\/([a-z0-9]+)\.supabase/i) || [])[1] || "NONE";
    const hasSecret =
      /^SUPABASE_SECRET_KEY=.+/m.test(t) || /^SUPABASE_SERVICE_ROLE_KEY=.+/m.test(t);
    const hasCron = /^CRON_SECRET=.+/m.test(t);
    console.log(`${p} => ref=${ref} secret=${hasSecret ? "yes" : "no"} cron=${hasCron ? "yes" : "no"}`);
  } catch {
    console.log(`${p} => missing`);
  }
}
