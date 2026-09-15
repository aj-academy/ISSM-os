import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const file = path.resolve(".env.local");
if (!existsSync(file)) {
  console.log("secret_line=MISSING_FILE");
  process.exit(0);
}

const raw = readFileSync(file, "utf8");
const lines = raw.split(/\r?\n/);
console.log(`file_lines=${lines.length}`);
console.log(`file_has_bom=${raw.charCodeAt(0) === 0xfeff}`);

const secretLines = lines
  .map((line, index) => ({ line, index: index + 1 }))
  .filter(({ line }) => line.trim().startsWith("SUPABASE_SECRET_KEY"));

console.log(`secret_line_count=${secretLines.length}`);
for (const { line, index } of secretLines) {
  const i = line.indexOf("=");
  const rawValue = i >= 0 ? line.slice(i + 1) : "";
  const trimmed = rawValue.trim().replace(/^['"]|['"]$/g, "");
  console.log(`secret_line_no=${index}`);
  console.log(`raw_value_length=${rawValue.length}`);
  console.log(`trimmed_length=${trimmed.length}`);
  console.log(`leading_space=${rawValue !== rawValue.trimStart()}`);
  console.log(`trailing_space=${rawValue !== rawValue.trimEnd()}`);
  console.log(`wrapped_in_quotes=${/^['"].*['"]$/.test(rawValue.trim())}`);
  console.log(`has_internal_whitespace=${/\s/.test(trimmed)}`);
  console.log(`prefix_ok=${trimmed.startsWith("sb_secret_")}`);
  console.log(`looks_truncated=${trimmed.startsWith("sb_secret_") && trimmed.length < 40}`);
}
