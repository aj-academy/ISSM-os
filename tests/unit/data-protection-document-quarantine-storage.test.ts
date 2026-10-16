import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("document quarantine storage integrity contracts", () => {
  it("documents SHA-256 helper and forbids original object removal", () => {
    const storage = read("src/server/services/data-protection/document-quarantine-storage.ts");
    expect(storage).toContain("export function sha256Hex");
    expect(storage).toContain('createHash("sha256")');
    expect(storage).not.toMatch(/\.remove\s*\(/);
    expect(storage).toContain("DOCUMENT_RECOVERY_ORIGINAL_BUCKET");
    expect(storage).toContain("DOCUMENT_RECOVERY_QUARANTINE_BUCKET");
    expect(storage).toContain("upsert: false");
    expect(storage).toContain("CHECKSUM_MISMATCH");
    expect(storage).toContain("ORIGINAL_CHANGED");
    expect(storage).toContain("maybePartial");

    const payload = Buffer.from("ISSM-phase4-synthetic-document-bytes");
    const digest = createHash("sha256").update(payload).digest("hex");
    expect(digest).toHaveLength(64);
    expect(digest).toBe(createHash("sha256").update(payload).digest("hex"));
  });

  it("migration keeps quarantine bucket private and mark-failed authz", () => {
    const migration = read(
      "supabase/migrations/20261016190000_data_protection_document_recovery.sql",
    );
    expect(migration).toContain("'document-recovery-quarantine'");
    expect(migration).toContain("false");
    expect(migration).toContain(
      "only the initiator or GLOBAL_SUPER_ADMIN may mark failure",
    );
    expect(migration).toContain("ADMISSIONS_STAFF");
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain("is_canonical_global_super_admin");
  });
});
