import { readFileSync, writeFileSync } from "node:fs";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

for (const file of walk(path.join(process.cwd(), "src/app/(protected)"))) {
  let src = readFileSync(file, "utf8");
  const original = src;
  if (!src.includes("DashboardShell")) continue;
  if (!src.includes("<SuperAdminNav") && !src.includes("<RoleNav")) {
    src = src.replace(/^import \{ SuperAdminNav \} from "@\/components\/layout\/super-admin-nav";\r?\n/m, "");
    src = src.replace(/^import \{ RoleNav \} from "@\/components\/layout\/role-nav";\r?\n/m, "");
    src = src.replace(
      /^import \{ coordinatorNavLinks \} from "@\/components\/layout\/app-nav-links";\r?\n/m,
      "",
    );
    src = src.replace(
      /^import \{ facultyNavLinks \} from "@\/components\/layout\/app-nav-links";\r?\n/m,
      "",
    );
    src = src.replace(
      /^import \{ studentNavLinks \} from "@\/components\/layout\/app-nav-links";\r?\n/m,
      "",
    );
    src = src.replace(
      /^import \{ coordinatorNavLinks, facultyNavLinks \} from "@\/components\/layout\/app-nav-links";\r?\n/m,
      "",
    );
  }
  if (src !== original) writeFileSync(file, src, "utf8");
}
