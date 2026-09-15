import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["supabase", "orgs", "list", "--output", "json"], {
  encoding: "utf8",
  shell: true,
});

const combined = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
if (combined.includes("Access token not provided") || combined.includes("LegacyPlatformAuthRequiredError")) {
  console.log("login_status=NO");
  process.exit(0);
}
if (result.status === 0) {
  console.log("login_status=YES");
  process.exit(0);
}
console.log("login_status=UNKNOWN");
process.exit(0);
