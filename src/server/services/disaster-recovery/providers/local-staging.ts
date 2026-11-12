import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

async function sha256FileStreaming(filePath: string): Promise<{ hex: string; bytes: number }> {
  const hash = createHash("sha256");
  let bytes = 0;
  await pipeline(
    createReadStream(filePath, { highWaterMark: 1024 * 1024 }),
    new Transform({
      transform(chunk, _enc, cb) {
        bytes += chunk.byteLength;
        hash.update(chunk);
        cb();
      },
    }),
  );
  return { hex: hash.digest("hex"), bytes };
}

/**
 * Local encrypted staging for isolated tests / lab only.
 * Never points at production Google Drive. Path must be explicitly configured.
 */
export function createLocalStagingProvider(rootDir: string): OffsiteBackupProvider {
  const root = path.resolve(rootDir);

  async function ensureRoot() {
    await mkdir(root, { recursive: true });
  }

  return {
    kind: "LOCAL_STAGING",
    isConfigured: () => Boolean(rootDir.trim()),
    async uploadEncryptedArtifact(input) {
      if (!rootDir.trim()) {
        return {
          code: "NOT_CONFIGURED",
          provider: "LOCAL_STAGING",
          message: "ISSM_BACKUP_LOCAL_STAGING_DIR is not set.",
        };
      }
      await ensureRoot();
      const remotePath = path.join(input.jobId, input.artifactName);
      const absolute = path.join(root, remotePath);
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, input.encryptedBytes);
      const actual = sha256Hex(input.encryptedBytes);
      if (actual !== input.sha256) {
        return {
          code: "FAILED",
          provider: "LOCAL_STAGING",
          message: "Uploaded bytes SHA256 mismatch.",
        };
      }
      return {
        code: "OK",
        provider: "LOCAL_STAGING",
        remotePath: remotePath.replace(/\\/g, "/"),
        bytes: input.encryptedBytes.byteLength,
        sha256: actual,
      };
    },
    async uploadEncryptedArtifactFromFile(input) {
      if (!rootDir.trim()) {
        return {
          code: "NOT_CONFIGURED",
          provider: "LOCAL_STAGING",
          message: "ISSM_BACKUP_LOCAL_STAGING_DIR is not set.",
        };
      }
      await ensureRoot();
      const remotePath = path.join(input.jobId, input.artifactName);
      const absolute = path.join(root, remotePath);
      await mkdir(path.dirname(absolute), { recursive: true });
      await copyFile(input.encryptedPath, absolute);
      const actual = await sha256FileStreaming(absolute);
      if (actual.hex !== input.sha256) {
        return {
          code: "FAILED",
          provider: "LOCAL_STAGING",
          message: "Uploaded file SHA256 mismatch.",
        };
      }
      return {
        code: "OK",
        provider: "LOCAL_STAGING",
        remotePath: remotePath.replace(/\\/g, "/"),
        bytes: actual.bytes,
        sha256: actual.hex,
      };
    },
    async listArtifacts(prefix) {
      if (!rootDir.trim()) {
        return { code: "NOT_CONFIGURED", message: "Local staging not configured." };
      }
      await ensureRoot();
      const dir = path.join(root, prefix);
      try {
        const names = await readdir(dir);
        const items = [];
        for (const name of names) {
          const absolute = path.join(dir, name);
          const info = await stat(absolute);
          if (!info.isFile()) continue;
          const bytes = await readFile(absolute);
          items.push({
            remotePath: `${prefix}/${name}`.replace(/\\/g, "/"),
            bytes: info.size,
            sha256: sha256Hex(bytes),
            modifiedAt: info.mtime.toISOString(),
          });
        }
        return { code: "OK", items };
      } catch {
        return { code: "OK", items: [] };
      }
    },
    async verifyArtifact(input) {
      if (!rootDir.trim()) {
        return { code: "NOT_CONFIGURED", message: "Local staging not configured." };
      }
      const absolute = path.join(root, input.remotePath);
      // Containment: remotePath must stay under staging root.
      const rel = path.relative(root, absolute);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        return { code: "MISMATCH", message: "Remote path escapes staging root." };
      }
      try {
        const actual = await sha256FileStreaming(absolute);
        if (actual.hex !== input.expectedSha256) {
          return { code: "MISMATCH", message: "Checksum mismatch." };
        }
        return { code: "OK" };
      } catch {
        return { code: "NOT_FOUND", message: "Artifact not found." };
      }
    },
  };
}
