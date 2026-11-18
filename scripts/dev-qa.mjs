/**
 * Launches Next.js dev server isolated to QA Supabase (`wfjfqrhrvfxhtehipnwv`).
 * Fail-closed: aborts before spawning Next.js if any QA credential is missing or
 * any Production/messaging/payment credential could be loaded. Never edits .env.local.
 */
import { spawn } from "node:child_process";
import net from "node:net";
import { buildSafeQaChildEnv } from "./lib/qa-runtime-guard.mjs";

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function pickPort(preferred = 3015) {
  for (let p = preferred; p < preferred + 20; p++) {
    if (await isPortAvailable(p)) return String(p);
  }
  throw new Error("No free local port available in range 3015-3034");
}

const requested = Number(process.env.ISSM_QA_APP_PORT || 3015);
const port = await pickPort(Number.isFinite(requested) && requested > 0 ? requested : 3015);

const check = buildSafeQaChildEnv({
  root: process.cwd(),
  baseEnv: process.env,
  port,
});

if (!check.ok) {
  console.error("REFUSED: QA runtime environment failed safety verification.");
  console.error(
    JSON.stringify(
      {
        qaRef: check.qaRef,
        urlRef: check.urlRef,
        loadedFiles: check.loadedFiles,
        shadowedLocalKeyCount: check.shadowedLocalKeyCount,
        missingCredentials: check.missingCredentials,
        reasons: check.reasons,
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

console.log(`ISSM_QA_DEV_START ref=${check.qaRef} url=http://127.0.0.1:${port}`);

const child = spawn(
  process.execPath,
  ["--use-system-ca", "./node_modules/next/dist/bin/next", "dev", "-p", port, "-H", "127.0.0.1"],
  {
    cwd: process.cwd(),
    env: check.childEnv,
    stdio: "inherit",
    shell: false,
  },
);

child.on("exit", (code) => process.exit(code ?? 1));

