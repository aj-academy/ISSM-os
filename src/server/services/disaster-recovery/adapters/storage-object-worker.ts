/**
 * Phase 6B Storage object-byte backup adapter.
 * Downloads actual object bytes (never public URLs as substitutes).
 * Not point-in-time consistent across a long backup window — reports limitations.
 */

import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";
import type {
  StorageBackupAdapter,
  StorageBackupAdapterResult,
  StorageBackupPage,
  StorageObjectIndexEntry,
} from "@/server/services/disaster-recovery/adapters/storage-backup";

export type StorageHttpClient = {
  listObjects(input: {
    bucketId: string;
    prefix?: string;
    cursor: string | null;
    pageSize: number;
  }): Promise<StorageBackupPage>;
  downloadObject(input: {
    bucketId: string;
    objectPath: string;
  }): Promise<{ bytes: Buffer; contentLength: number | null; etag: string | null } | null>;
};

/**
 * Supabase Storage REST client (service-role / dedicated backup key only).
 * Requires ISSM_BACKUP_STORAGE_URL + ISSM_BACKUP_STORAGE_SERVICE_KEY.
 * Never uses NEXT_PUBLIC anon key for private buckets.
 */
export function createSupabaseStorageHttpClient(): StorageHttpClient | null {
  const base = (process.env.ISSM_BACKUP_STORAGE_URL ?? "").trim().replace(/\/$/, "");
  const key = (process.env.ISSM_BACKUP_STORAGE_SERVICE_KEY ?? "").trim();
  if (!base || !key) return null;

  const headers = {
    Authorization: `Bearer ${key}`,
    apikey: key,
  };

  return {
    async listObjects({ bucketId, prefix, cursor, pageSize }) {
      const offset = cursor ? Number(cursor) || 0 : 0;
      const url = new URL(`${base}/storage/v1/object/list/${encodeURIComponent(bucketId)}`);
      const body = {
        prefix: prefix ?? "",
        limit: pageSize,
        offset,
        sortBy: { column: "name", order: "asc" },
      };
      const res = await fetch(url, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`Storage list failed (${res.status})`);
      }
      const rows = (await res.json()) as Array<{
        name?: string;
        id?: string;
        updated_at?: string;
        metadata?: { size?: number; eTag?: string };
      }>;
      const items: StorageObjectIndexEntry[] = (rows ?? [])
        .filter((r) => r.name)
        .map((r) => ({
          bucketId,
          objectPath: prefix ? `${prefix.replace(/\/$/, "")}/${r.name}` : String(r.name),
          sizeBytes: Number(r.metadata?.size ?? 0),
          etag: r.metadata?.eTag ?? null,
          sha256: null,
          updatedAt: r.updated_at ?? null,
        }));
      const nextCursor = items.length >= pageSize ? String(offset + pageSize) : null;
      return { items, nextCursor };
    },
    async downloadObject({ bucketId, objectPath }) {
      const url = `${base}/storage/v1/object/${encodeURIComponent(bucketId)}/${objectPath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      const res = await fetch(url, { method: "GET", headers });
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Storage download failed (${res.status}) for ${objectPath}`);
      }
      const ab = await res.arrayBuffer();
      const bytes = Buffer.from(ab);
      return {
        bytes,
        contentLength: Number(res.headers.get("content-length") ?? bytes.byteLength),
        etag: res.headers.get("etag"),
      };
    },
  };
}

export function createRealStorageBackupAdapter(client?: StorageHttpClient | null): StorageBackupAdapter {
  const enabled = (process.env.ISSM_BACKUP_STORAGE_ENABLED ?? "")
    .trim()
    .toLowerCase();
  const isOn = enabled === "true" || enabled === "1" || enabled === "yes";
  const http = client ?? createSupabaseStorageHttpClient();

  return {
    isConfigured: () => isOn && Boolean(http),
    async listObjectsPage(input) {
      if (!isOn || !http) {
        return {
          code: "NOT_CONFIGURED",
          message: "Storage backup adapter is not configured.",
        };
      }
      try {
        return await http.listObjects(input);
      } catch (error) {
        return {
          code: "FAILED",
          message: error instanceof Error ? error.message : "list failed",
        };
      }
    },
    async downloadObject(input) {
      if (!isOn || !http) {
        return { code: "NOT_CONFIGURED", message: "Storage backup adapter is not configured." };
      }
      try {
        const hit = await http.downloadObject(input);
        if (!hit) return { code: "NOT_FOUND" };
        return { code: "OK", bytes: hit.bytes, sha256: sha256Hex(hit.bytes) };
      } catch (error) {
        return {
          code: "FAILED",
          message: error instanceof Error ? error.message : "download failed",
        };
      }
    },
    async backupBucket(input): Promise<StorageBackupAdapterResult> {
      if (!isOn || !http) {
        return { code: "NOT_CONFIGURED", message: "Storage backup adapter is not configured." };
      }
      const index: StorageObjectIndexEntry[] = [];
      const objectBytes: Array<{ path: string; bytes: Buffer; sha256: string }> = [];
      const missingPaths: string[] = [];
      const notes: string[] = [
        "Storage backup is not a guaranteed point-in-time snapshot across long windows.",
        "Objects added/removed mid-backup are reported when detected.",
      ];
      let cursor: string | null = null;
      let pages = 0;
      const seen = new Set<string>();

      try {
        while (index.length < input.maxObjects) {
          const page = await http.listObjects({
            bucketId: input.bucketId,
            cursor,
            pageSize: Math.min(100, input.maxObjects - index.length),
          });
          pages += 1;
          for (const item of page.items) {
            if (seen.has(item.objectPath)) continue;
            seen.add(item.objectPath);
            const downloaded = await http.downloadObject({
              bucketId: input.bucketId,
              objectPath: item.objectPath,
            });
            if (!downloaded) {
              missingPaths.push(`${input.bucketId}/${item.objectPath}`);
              continue;
            }
            const digest = sha256Hex(downloaded.bytes);
            // Changed-object detection: size mismatch vs list metadata.
            if (item.sizeBytes > 0 && downloaded.bytes.byteLength !== item.sizeBytes) {
              notes.push(
                `Changed during backup window: ${item.objectPath} (listed ${item.sizeBytes}, downloaded ${downloaded.bytes.byteLength}).`,
              );
            }
            index.push({
              ...item,
              sizeBytes: downloaded.bytes.byteLength,
              etag: downloaded.etag,
              sha256: digest,
            });
            objectBytes.push({
              path: `${input.bucketId}/${item.objectPath}`,
              bytes: downloaded.bytes,
              sha256: digest,
            });
            if (index.length >= input.maxObjects) break;
          }
          cursor = page.nextCursor;
          if (!cursor) break;
          if (pages > 10_000) {
            return { code: "FAILED", message: "Pagination exceeded safety limit." };
          }
        }
        notes.push(`pages=${pages}`, `objects=${index.length}`, `missing=${missingPaths.length}`);
        return { code: "OK", index, objectBytes, missingPaths, notes };
      } catch (error) {
        return {
          code: "FAILED",
          message: error instanceof Error ? error.message : "storage backup failed",
        };
      }
    },
  };
}
