import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";

/**
 * Supabase Storage object-byte backup adapter (Phase 6A).
 * Handles pagination contracts, checksums, and private-bucket awareness.
 * Does not mutate production Storage. No production download without separate auth.
 */

export type StorageObjectIndexEntry = {
  bucketId: string;
  objectPath: string;
  sizeBytes: number;
  etag: string | null;
  sha256: string | null;
  updatedAt: string | null;
};

export type StorageBackupPage = {
  items: StorageObjectIndexEntry[];
  nextCursor: string | null;
};

export type StorageBackupAdapterResult =
  | {
      code: "OK";
      index: StorageObjectIndexEntry[];
      objectBytes: Array<{ path: string; bytes: Buffer; sha256: string }>;
      missingPaths: string[];
      notes: string[];
    }
  | { code: "NOT_CONFIGURED"; message: string }
  | { code: "FAILED"; message: string };

export interface StorageBackupAdapter {
  isConfigured(): boolean;
  listObjectsPage(input: {
    bucketId: string;
    cursor: string | null;
    pageSize: number;
  }): Promise<StorageBackupPage | { code: "NOT_CONFIGURED" | "FAILED"; message: string }>;
  downloadObject(input: {
    bucketId: string;
    objectPath: string;
  }): Promise<
    | { code: "OK"; bytes: Buffer; sha256: string }
    | { code: "NOT_FOUND" }
    | { code: "NOT_CONFIGURED" | "FAILED"; message: string }
  >;
  backupBucket(input: {
    jobId: string;
    bucketId: string;
    maxObjects: number;
  }): Promise<StorageBackupAdapterResult>;
}

export function createStorageBackupAdapter(): StorageBackupAdapter {
  const configured = (process.env.ISSM_BACKUP_STORAGE_ENABLED ?? "")
    .trim()
    .toLowerCase();
  const enabled = configured === "true" || configured === "1" || configured === "yes";

  return {
    isConfigured: () => enabled,
    async listObjectsPage() {
      if (!enabled) {
        return {
          code: "NOT_CONFIGURED",
          message: "Storage backup adapter is disabled (ISSM_BACKUP_STORAGE_ENABLED).",
        };
      }
      return {
        code: "NOT_CONFIGURED",
        message:
          "Storage listing against live buckets is reserved for the dedicated backup worker (Phase 6B).",
      };
    },
    async downloadObject() {
      if (!enabled) {
        return {
          code: "NOT_CONFIGURED",
          message: "Storage backup adapter is disabled.",
        };
      }
      return {
        code: "NOT_CONFIGURED",
        message: "Storage download is reserved for the dedicated backup worker (Phase 6B).",
      };
    },
    async backupBucket() {
      if (!enabled) {
        return {
          code: "NOT_CONFIGURED",
          message: "Storage backup adapter is disabled.",
        };
      }
      return {
        code: "NOT_CONFIGURED",
        message: "Storage byte backup execution is inactive in Phase 6A.",
      };
    },
  };
}

/** Synthetic adapter for pagination / checksum / missing-object tests. */
export function createSyntheticStorageBackupAdapter(input: {
  objects: Array<{ bucketId: string; objectPath: string; body: Buffer }>;
  missingPaths?: string[];
}): StorageBackupAdapter {
  const map = new Map(
    input.objects.map((o) => [`${o.bucketId}:${o.objectPath}`, o] as const),
  );
  return {
    isConfigured: () => true,
    async listObjectsPage({ bucketId, cursor, pageSize }) {
      const all = input.objects
        .filter((o) => o.bucketId === bucketId)
        .map((o) => ({
          bucketId: o.bucketId,
          objectPath: o.objectPath,
          sizeBytes: o.body.byteLength,
          etag: null,
          sha256: sha256Hex(o.body),
          updatedAt: null,
        }));
      const start = cursor ? Number(cursor) || 0 : 0;
      const slice = all.slice(start, start + pageSize);
      const next = start + pageSize < all.length ? String(start + pageSize) : null;
      return { items: slice, nextCursor: next };
    },
    async downloadObject({ bucketId, objectPath }) {
      const hit = map.get(`${bucketId}:${objectPath}`);
      if (!hit) return { code: "NOT_FOUND" };
      return { code: "OK", bytes: hit.body, sha256: sha256Hex(hit.body) };
    },
    async backupBucket({ bucketId, maxObjects }) {
      const selected = input.objects.filter((o) => o.bucketId === bucketId).slice(0, maxObjects);
      return {
        code: "OK",
        index: selected.map((o) => ({
          bucketId: o.bucketId,
          objectPath: o.objectPath,
          sizeBytes: o.body.byteLength,
          etag: null,
          sha256: sha256Hex(o.body),
          updatedAt: null,
        })),
        objectBytes: selected.map((o) => ({
          path: `${o.bucketId}/${o.objectPath}`,
          bytes: o.body,
          sha256: sha256Hex(o.body),
        })),
        missingPaths: input.missingPaths ?? [],
        notes: ["Synthetic storage backup for isolated tests only."],
      };
    },
  };
}
