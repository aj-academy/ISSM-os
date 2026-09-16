import { readFileSync, writeFileSync } from "node:fs";
import { globSync } from "node:glob";
import path from "node:path";

const root = process.cwd();
const files = globSync("src/app/(protected)/**/*.tsx", { cwd: root });

for (const rel of files) {
  const file = path.join(root, rel);
  let src = readFileSync(file, "utf8");
  if (!src.includes("DashboardShell")) continue;
  const original = src;

  src = src.replace(
    /nav=\{<SuperAdminNav current="([^"]+)" \/>\}/g,
    'sidebarCurrent="$1"',
  );
  src = src.replace(
    /nav=\{\s*<RoleNav current="([^"]+)" links=\{[^}]+\} \/>\s*\}/g,
    'sidebarCurrent="$1"',
  );

  if (src !== original) {
    writeFileSync(file, src, "utf8");
    console.log("updated", rel);
  }
}
