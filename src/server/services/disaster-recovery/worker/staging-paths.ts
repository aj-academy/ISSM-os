/**
 * Staging path containment for streaming backup workers.
 * Rejects path escape outside an approved absolute staging root.
 */

import path from "node:path";

export function resolveApprovedStagingRoot(stagingRoot: string): string {
  const trimmed = stagingRoot.trim();
  if (!trimmed) {
    throw new Error("STAGING_ROOT_REQUIRED");
  }
  const resolved = path.resolve(trimmed);
  if (!path.isAbsolute(resolved)) {
    throw new Error("STAGING_ROOT_MUST_BE_ABSOLUTE");
  }
  return resolved;
}

/** Ensure candidate resolves inside root (or equals root). */
export function assertPathInsideStagingRoot(stagingRoot: string, candidate: string): string {
  const root = resolveApprovedStagingRoot(stagingRoot);
  const resolved = path.resolve(candidate);
  const rel = path.relative(root, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("STAGING_PATH_ESCAPE");
  }
  return resolved;
}

export function jobStreamingStagingDir(stagingRoot: string, jobId: string): string {
  const safeJob = jobId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return assertPathInsideStagingRoot(
    stagingRoot,
    path.join(resolveApprovedStagingRoot(stagingRoot), safeJob, "stream-db"),
  );
}
