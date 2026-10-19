import { createHash } from "node:crypto";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const downloadMock = vi.fn();

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    storage: {
      from: () => ({
        download: downloadMock,
        upload: vi.fn(),
        list: vi.fn(),
      }),
    },
  }),
}));

vi.mock("@/server/services/data-protection/document-recovery-gate", () => ({
  assertDocumentRecoveryEnabled: () => undefined,
}));

vi.mock("@/lib/logger/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

describe("quarantine checksum mismatch handling", () => {
  beforeEach(() => {
    downloadMock.mockReset();
  });

  it("throws CHECKSUM_MISMATCH when quarantine bytes diverge from expected digest", async () => {
    const { verifyQuarantineCopy, DocumentQuarantineStorageError, sha256Hex } = await import(
      "@/server/services/data-protection/document-quarantine-storage"
    );

    const expectedBytes = Buffer.from("canonical-quarantine-payload");
    const expected = sha256Hex(expectedBytes);
    const wrongBytes = Buffer.from("tampered-quarantine-payload");

    downloadMock.mockResolvedValue({
      data: {
        arrayBuffer: async () =>
          wrongBytes.buffer.slice(
            wrongBytes.byteOffset,
            wrongBytes.byteOffset + wrongBytes.byteLength,
          ),
        type: "application/pdf",
      },
      error: null,
    });

    await expect(
      verifyQuarantineCopy({
        recoveryBucket: "document-recovery-quarantine",
        recoveryPath: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/recovery/x/y",
        expectedChecksum: expected,
      }),
    ).rejects.toMatchObject({
      name: "DocumentQuarantineStorageError",
      kind: "CHECKSUM_MISMATCH",
      maybePartial: true,
    });

    expect(createHash("sha256").update(wrongBytes).digest("hex")).not.toBe(expected);
    expect(DocumentQuarantineStorageError).toBeTypeOf("function");
  });

  it("accepts matching digest", async () => {
    const { verifyQuarantineCopy, sha256Hex } = await import(
      "@/server/services/data-protection/document-quarantine-storage"
    );
    const bytes = Buffer.from("matching-quarantine-payload");
    const digest = sha256Hex(bytes);
    downloadMock.mockResolvedValue({
      data: {
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        type: "application/pdf",
      },
      error: null,
    });

    const out = await verifyQuarantineCopy({
      recoveryBucket: "document-recovery-quarantine",
      recoveryPath: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/recovery/x/y",
      expectedChecksum: digest,
    });
    expect(out.checksum).toBe(digest);
    expect(out.fileSize).toBe(bytes.byteLength);
  });
});
