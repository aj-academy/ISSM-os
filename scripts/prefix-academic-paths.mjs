import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";

const roots = ["src", "tests", "docs", "README.md"];
const skip = new Set(["node_modules", ".next", "supabase"]);

const pairs = [
  ["/super-admin", "/academics/super-admin"],
  ["/coordinator", "/academics/coordinator"],
  ["/faculty", "/academics/faculty"],
  ["/student", "/academics/student"],
];

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, files);
    else if (/\.(ts|tsx|md|mjs)$/.test(name)) files.push(full);
  }
  return files;
}

const files = [];
for (const root of roots) {
  const full = path.resolve(root);
  try {
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  } catch {
    // ignore
  }
}

let changed = 0;
for (const file of files) {
  if (file.includes(`${path.sep}lib${path.sep}modules${path.sep}`)) continue;
  let text = readFileSync(file, "utf8");
  const original = text;
  for (const [from, to] of pairs) {
    text = text.replaceAll(`"${from}`, `"${to}`);
    text = text.replaceAll(`'${from}`, `'${to}`);
    text = text.replaceAll(`\`${from}`, `\`${to}`);
  }
  text = text.replaceAll("/academics/academics/", "/academics/");
  text = text.replaceAll("/academics/academics/", "/academics/");
  if (text !== original) {
    writeFileSync(file, text);
    changed += 1;
    console.log(path.relative(process.cwd(), file));
  }
}
console.log(`updated_files=${changed}`);
